/**
 * Pure Logic Helpers for RP Skill | Ranjan Pathshala Complete Zero-Cost Ops Pack.
 *
 * Strictly honors all product invariants:
 *  - NO referral system anywhere.
 *  - NO Daily Owner Digest.
 *  - ALL staff & superadmin remain eligible to take tests and appear in rankings.
 *  - ₹0 hosting (GitHub Pages + Google Apps Script + free Telegram + wa.me links).
 */

export interface AudioBookmarkItem {
  id: string;
  seconds: number;
  label: string;
  createdAt: string;
}

export interface CustomTypingEvalResult {
  totalWords: number;
  typedWords: number;
  correctWords: number;
  wpm: number;
  accuracy: number;
  durationSec: number;
}

export interface PincodeServiceCheck {
  pincode: string;
  serviceable: boolean;
  reason: string;
}

export interface DispatchLabelOrder {
  orderId: string;
  name: string;
  phone: string;
  address: string;
  city: string;
  pincode: string;
  bookTitle: string;
  format: string;
  invoiceNo?: string;
}

export interface UploadLinkCheckResult {
  status: 'empty' | 'ok' | 'invalid' | 'duplicate';
  message: string;
  duplicateTitles: string[];
}

export type ThemePreference = 'light' | 'dark' | 'auto';
export type UiLanguage = 'en' | 'hi';

/* --- #7 Pincode Serviceability --- */
export function parseBlockedPinPrefixes(raw: unknown): string[] {
  return String(raw || '')
    .split(/[\s,;]+/)
    .map((s) => s.replace(/\D/g, ''))
    .filter((s) => s.length >= 2 && s.length <= 6);
}

export function checkPincodeServiceability(rawPin: unknown, blockedPrefixes: ReadonlyArray<string> = []): PincodeServiceCheck {
  const pincode = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
  if (!/^[1-9][0-9]{5}$/.test(pincode)) {
    return { pincode, serviceable: false, reason: 'Enter a valid 6-digit Indian PIN code.' };
  }
  const hit = (blockedPrefixes || []).find((pref) => pref && pincode.startsWith(pref));
  if (hit) {
    return {
      pincode,
      serviceable: false,
      reason: `Courier dispatch is temporarily paused for PIN zone ${hit}xxx. Contact Help Desk before paying.`,
    };
  }
  return { pincode, serviceable: true, reason: 'Courier serviceable (Advance-only · 2–3 working day dispatch).' };
}

/* --- #8 RTO Summary --- */
export function computeRtoSummary(orders: ReadonlyArray<Record<string, unknown>> = []): {
  rtoCount: number;
  pendingCount: number;
  shippedCount: number;
  deliveredCount: number;
} {
  let rtoCount = 0;
  let pendingCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  for (const o of orders || []) {
    const st = String(o.status ?? o.Status ?? '').toUpperCase().trim();
    if (st === 'RTO' || st === 'RETURNED') rtoCount += 1;
    else if (st === 'PENDING') pendingCount += 1;
    else if (st === 'SHIPPED') shippedCount += 1;
    else if (st === 'DELIVERED') deliveredCount += 1;
  }
  return { rtoCount, pendingCount, shippedCount, deliveredCount };
}

/* --- #9 Sequential Invoice Numbers --- */
export function formatSequentialInvoiceNo(prefix: string, seq: number, year: number = new Date().getFullYear()): string {
  const cleanPrefix = String(prefix || 'RPS').replace(/[^A-Z0-9-]/gi, '').toUpperCase().slice(0, 8) || 'RPS';
  const safeSeq = Math.max(1, Math.floor(Number(seq) || 1));
  const padded = String(safeSeq).padStart(4, '0');
  const yr = String(Math.floor(Number(year) || new Date().getFullYear()));
  return `${cleanPrefix}-${yr}-${padded}`;
}

/* --- #10 Bulk A4 Dispatch Labels HTML (XSS-safe) --- */
function escHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildA4DispatchLabelsHtml(orders: ReadonlyArray<DispatchLabelOrder>, senderLabel = 'RP Skill | Ranjan Pathshala'): string {
  const safeSender = escHtml(senderLabel);
  const cards = (orders || []).map((o) => `
    <div class="rp-label-card">
      <div class="rp-label-top">
        <strong>TO: ${escHtml(o.name)}</strong>
        <span>${escHtml(o.invoiceNo || o.orderId)}</span>
      </div>
      <div class="rp-label-addr">${escHtml(o.address)}<br>${escHtml(o.city)}${o.pincode ? ` — <strong>${escHtml(o.pincode)}</strong>` : ''}</div>
      <div class="rp-label-phone">Ph: ${escHtml(o.phone || '-')}</div>
      <div class="rp-label-foot">
        <span>Item: ${escHtml(o.bookTitle)} (${escHtml(o.format)})</span>
        <span>PREPAID · NON-COD</span>
      </div>
      <div class="rp-label-from">From: ${safeSender}</div>
    </div>
  `).join('');
  return `<div class="rp-a4-labels-grid">${cards}</div>`;
}

/* --- #13 Audio Dictation Bookmarks --- */
export function formatBookmarkTime(seconds: number): string {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function upsertAudioBookmark(
  existing: ReadonlyArray<AudioBookmarkItem>,
  seconds: number,
  label: string,
  nowIso: string = new Date().toISOString()
): AudioBookmarkItem[] {
  const cleanSec = Math.max(0, Math.floor(Number(seconds) || 0));
  const cleanLabel = String(label || `Marker ${formatBookmarkTime(cleanSec)}`).trim().slice(0, 60);
  const list = Array.isArray(existing) ? existing.filter((b) => Math.abs(b.seconds - cleanSec) > 1) : [];
  list.push({ id: `bm-${cleanSec}-${list.length + 1}`, seconds: cleanSec, label: cleanLabel, createdAt: nowIso });
  return list.sort((a, b) => a.seconds - b.seconds).slice(0, 20);
}

/* --- #14 Custom Passage Typing Evaluation --- */
export function evaluateCustomPassageTyping(
  masterText: string,
  typedText: string,
  elapsedSeconds: number
): CustomTypingEvalResult {
  const masterWords = String(masterText || '').trim().split(/\s+/).filter(Boolean);
  const typedWords = String(typedText || '').trim().split(/\s+/).filter(Boolean);
  const durationSec = Math.max(1, Math.round(Number(elapsedSeconds) || 1));
  let correctWords = 0;
  const cmpLen = Math.min(masterWords.length, typedWords.length);
  for (let i = 0; i < cmpLen; i++) {
    if (masterWords[i] === typedWords[i]) correctWords += 1;
  }
  const minutes = durationSec / 60;
  const wpm = Math.round((typedWords.length / minutes) * 10) / 10;
  const accuracy = typedWords.length > 0 ? Math.round((correctWords / typedWords.length) * 1000) / 10 : 0;
  return {
    totalWords: masterWords.length,
    typedWords: typedWords.length,
    correctWords,
    wpm,
    accuracy,
    durationSec,
  };
}

/* --- #15 Core Bilingual Dictionary (EN / HI) --- */
export const CORE_PRACTICE_I18N: Readonly<Record<string, { en: string; hi: string }>> = {
  start_practice: { en: 'Start Practicing', hi: 'अभ्यास शुरू करें' },
  dashboard: { en: 'Dashboard', hi: 'डैशबोर्ड' },
  audio_dictations: { en: 'Audio Dictations', hi: 'ऑडियो डिक्टेशन' },
  typing_tests: { en: 'Typing Tests', hi: 'टाइपिंग टेस्ट' },
  live_tests: { en: 'Live Tests', hi: 'लाइव टेस्ट' },
  leaderboard: { en: 'Leaderboard', hi: 'रैंक सूची' },
  book_store: { en: 'Book Store', hi: 'बुक स्टोर' },
  help_desk: { en: 'Help Desk', hi: 'सहायता केंद्र' },
  weak_words: { en: 'Weak Words Drill', hi: 'कमज़ोर शब्द अभ्यास' },
  custom_typing: { en: 'Custom Passage Drill', hi: 'कस्टम पैराग्राफ अभ्यास' },
  submit_test: { en: 'Submit Test', hi: 'टेस्ट सबमिट करें' },
  shortcuts: { en: 'Shortcuts', hi: 'शॉर्टकट्स' },
};

export function translatePracticeLabel(key: string, lang: UiLanguage): string {
  const entry = CORE_PRACTICE_I18N[key];
  if (!entry) return key;
  return lang === 'hi' ? entry.hi : entry.en;
}

/* --- #16 Exam Countdown & Streak Recovery --- */
export function computeExamCountdown(targetYmd: unknown, todayYmd?: string): {
  valid: boolean;
  daysLeft: number | null;
  label: string;
} {
  const clean = String(targetYmd || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return { valid: false, daysLeft: null, label: 'Set target exam date' };
  }
  const today = todayYmd && /^\d{4}-\d{2}-\d{2}$/.test(todayYmd)
    ? todayYmd
    : new Date().toISOString().slice(0, 10);
  const diff = Math.round((Date.parse(`${clean}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
  if (diff < 0) return { valid: true, daysLeft: diff, label: `Exam passed (${clean})` };
  if (diff === 0) return { valid: true, daysLeft: 0, label: 'Exam is TODAY — stay calm!' };
  return { valid: true, daysLeft: diff, label: `${diff} day${diff === 1 ? '' : 's'} left` };
}

export function computeStreakRecoveryNote(lastPracticeYmd: unknown, todayYmd?: string): {
  needsRecovery: boolean;
  message: string;
} {
  const clean = String(lastPracticeYmd || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return { needsRecovery: false, message: 'Complete 1 short drill today to start your streak.' };
  }
  const today = todayYmd && /^\d{4}-\d{2}-\d{2}$/.test(todayYmd)
    ? todayYmd
    : new Date().toISOString().slice(0, 10);
  const gap = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${clean}T00:00:00Z`)) / 86400000);
  if (gap === 2) {
    return { needsRecovery: true, message: '1 day missed — finish 1 quick drill today to recover your momentum!' };
  }
  if (gap > 2) {
    return { needsRecovery: true, message: `${gap - 1} days gap — start with a 5-minute weak-word drill today.` };
  }
  return { needsRecovery: false, message: 'On track — keep your daily streak going!' };
}

/* --- #19 Auto-Sync Theme --- */
export function resolveEffectiveTheme(pref: ThemePreference, systemPrefersDark: boolean): 'light' | 'dark' {
  if (pref === 'dark') return 'dark';
  if (pref === 'light') return 'light';
  return systemPrefersDark ? 'dark' : 'light';
}

/* --- #21 Pre-Save Broken-Link & Duplicate URL Check --- */
export function checkUploadMaterialUrl(
  rawUrl: unknown,
  existingMaterials: ReadonlyArray<Record<string, unknown>> = []
): UploadLinkCheckResult {
  const str = String(rawUrl || '').trim();
  if (!str) return { status: 'empty', message: '', duplicateTitles: [] };
  let parsed: URL;
  try {
    parsed = new URL(str);
  } catch {
    return { status: 'invalid', message: 'Invalid URL — include https:// and a valid link.', duplicateTitles: [] };
  }
  if (parsed.protocol !== 'https:') {
    return { status: 'invalid', message: 'Use a secure https:// link (http/javascript links are blocked).', duplicateTitles: [] };
  }
  const norm = parsed.toString().replace(/\/+$/, '').toLowerCase();
  const dups: string[] = [];
  for (const m of existingMaterials || []) {
    if (!m || typeof m !== 'object') continue;
    const candidates = [
      m.url,
      m.URL,
      m.ContentOrUrl,
      m.contentOrUrl,
      m.audioUrl,
      m.AudioUrl,
      m.ThumbnailUrl,
      m.AttachedPdfUrl,
    ].filter(Boolean);
    if (candidates.some((c) => String(c || '').trim().replace(/\/+$/, '').toLowerCase() === norm)) {
      dups.push(String(m.title || m.Title || 'Existing Material').trim());
    }
  }
  if (dups.length > 0) {
    return {
      status: 'duplicate',
      message: `Duplicate link already used in: ${dups.slice(0, 3).join(', ')}`,
      duplicateTitles: dups,
    };
  }
  return { status: 'ok', message: 'Valid HTTPS link — no duplicate found.', duplicateTitles: [] };
}

/* --- #4 Staff Handover Checklist Template --- */
export const STAFF_HANDOVER_CHECKLIST_TEMPLATE = [
  'Shift Handover Checklist:',
  '- [ ] Pending fee proofs checked (duplicate UTRs rejected)',
  '- [ ] Approved physical books packed (packing proof link added)',
  '- [ ] Urgent support tickets replied (12h SLA)',
  '- [ ] Unanswered outline doubts cleared',
  '- Notes for next shift: ',
].join('\n');

/* --- #5 Own-Account Audit Row Detection --- */
export function isOwnAccountAuditRow(row: Record<string, unknown> | null | undefined): boolean {
  if (!row) return false;
  const actor = String(row.UserID ?? row.userId ?? row.ActorID ?? '').trim().toLowerCase();
  const target = String(row.TargetUserID ?? row.targetUserId ?? '').trim().toLowerCase();
  if (actor && target && actor === target) return true;
  const details = String(row.Details ?? row.details ?? '').toLowerCase();
  return Boolean(actor && details.includes(actor) && /(fee|order|refund|role|expiry|attendance|warning)/.test(details));
}

/* --- #20 Filter Old-Year Records for Archive CSV --- */
export function filterRowsBeforeYear(
  rows: ReadonlyArray<Record<string, unknown>> = [],
  cutoffYear: number
): Record<string, unknown>[] {
  const safeYear = Math.floor(Number(cutoffYear) || new Date().getFullYear());
  return (rows || []).filter((row) => {
    const raw = String(row.Timestamp ?? row.timestamp ?? row.CreatedAt ?? row.createdAt ?? row.Date ?? '').trim();
    const m = raw.match(/\b(20\d{2})\b/);
    if (!m) return false;
    return Number(m[1]) < safeYear;
  });
}

export function rowsToCsvString(rows: ReadonlyArray<Record<string, unknown>> = []): string {
  if (!rows || rows.length === 0) return '';
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r || {}))));
  const escCsv = (val: unknown) => {
    const s = String(val ?? '').replace(/\r?\n/g, ' ');
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [keys.map(escCsv).join(','), ...rows.map((r) => keys.map((k) => escCsv(r[k])).join(','))].join('\n');
}

/* --- #22 Weak-Word Quick Drill Extractor (Vault + History) --- */
export function extractWeakWordsForQuickDrill(
  vaultItems: ReadonlyArray<Record<string, unknown>> = [],
  historyRows: ReadonlyArray<Record<string, unknown>> = [],
  limit = 12
): string[] {
  const maxItems = Math.max(1, Math.min(30, Math.floor(Number(limit) || 12)));
  const out: string[] = [];
  const seen = new Set<string>();
  const pushWord = (raw: unknown) => {
    const clean = String(raw || '')
      .replace(/[^a-zA-Z\u0900-\u097F-]/g, '')
      .trim();
    const low = clean.toLowerCase();
    if (clean.length < 3 || seen.has(low)) return;
    seen.add(low);
    out.push(clean);
  };

  // Prioritize unmastered entries from Weak Outlines Vault
  const sortedVault = [...(Array.isArray(vaultItems) ? vaultItems : [])].sort((a, b) => {
    const am = Boolean(a?.mastered);
    const bm = Boolean(b?.mastered);
    if (am !== bm) return am ? 1 : -1;
    return Number(b?.mistakeCount || 0) - Number(a?.mistakeCount || 0);
  });
  for (const item of sortedVault) {
    if (out.length >= maxItems) break;
    pushWord(item?.word ?? item?.Word);
  }

  // Supplement from recent TEST_HISTORY rows (wrongWords / missedWords / WeakWords / repeatedMistakeWordsList)
  const recentHist = Array.isArray(historyRows) ? historyRows.slice(-20).reverse() : [];
  for (const h of recentHist) {
    if (out.length >= maxItems) break;
    if (!h || typeof h !== 'object') continue;
    const rep = h.repeatedMistakeWordsList;
    if (Array.isArray(rep)) {
      for (const entry of rep) {
        if (out.length >= maxItems) break;
        const w = entry && typeof entry === 'object' ? (entry as Record<string, unknown>).word : entry;
        pushWord(w);
      }
    }
    const rawStr = String(h.wrongWords ?? h.missedWords ?? h.WeakWords ?? '');
    if (rawStr) {
      for (const part of rawStr.split(/[\s,;]+/)) {
        if (out.length >= maxItems) break;
        pushWord(part);
      }
    }
  }
  return out.slice(0, maxItems);
}

/* --- #23 Resolve Latest Practice Date (YYYY-MM-DD) Across User + History --- */
export function resolveLatestPracticeYmd(
  user: Record<string, unknown> | null | undefined,
  historyRows: ReadonlyArray<Record<string, unknown>> = []
): string {
  const candidates: string[] = [];
  const collectDate = (raw: unknown) => {
    const s = String(raw || '').trim();
    if (!s || s === '-') return;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      candidates.push(s.slice(0, 10));
      return;
    }
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) {
      candidates.push(new Date(ms).toISOString().slice(0, 10));
    }
  };
  if (user && typeof user === 'object') {
    collectDate(user.lastPracticeDate ?? user.LastActive ?? user.lastActive);
  }
  for (const row of historyRows || []) {
    if (!row || typeof row !== 'object') continue;
    collectDate(row.Date ?? row.date ?? row.Timestamp ?? row.timestamp);
  }
  if (candidates.length === 0) return '';
  candidates.sort();
  return candidates[candidates.length - 1];
}

