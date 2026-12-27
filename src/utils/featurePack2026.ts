/**
 * Pure, testable helpers for RP Skill Portal feature upgrades:
 * #2 Audio resume timestamps | #3 Audio self-check tone | #5 Weak key & finger heatmap
 * #7 Read-only Evaluation Rule comparison | #10 CBT time-budget indicator
 * #11 CBT mistake-only re-test | #12 CBT palette status filter
 * #13 PDF page resume | #15 Video watch progress | #19 Book restock watch list
 * #21 Online app asset-update detector (no Service Worker required)
 * #23 Admin pre-exam Live Test readiness checklist
 */

// ---------------------------------------------------------------------------
// #2 & #15 — Media playback resume helpers
// ---------------------------------------------------------------------------
export const AUDIO_RESUME_STORAGE_KEY = 'rp_audio_resume_positions_v1';
export const PDF_RESUME_STORAGE_KEY = 'rp_pdf_resume_pages_v1';
export const VIDEO_PROGRESS_STORAGE_KEY = 'rp_video_watch_progress_v1';
export const BOOK_RESTOCK_WATCH_KEY = 'rp_book_restock_watch_v1';

export function formatTimestampMmSs(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function readJsonMap<T>(storageKey: string): Record<string, T> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storageKey: string, map: Record<string, T>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveMediaResumeTime(storageKey: string, itemId: string, seconds: number, duration = 0): void {
  const id = String(itemId || '').trim();
  if (!id || !Number.isFinite(seconds)) return;
  const map = readJsonMap<{ t: number; d: number; at: number }>(storageKey);
  if (duration > 0 && seconds >= duration - 4) {
    delete map[id];
  } else if (seconds >= 5) {
    map[id] = { t: Math.floor(seconds), d: Math.floor(duration || 0), at: Date.now() };
  }
  const keys = Object.keys(map);
  if (keys.length > 150) {
    keys.sort((a, b) => (map[a]?.at || 0) - (map[b]?.at || 0));
    keys.slice(0, keys.length - 150).forEach((k) => delete map[k]);
  }
  writeJsonMap(storageKey, map);
}

export function readMediaResumeTime(storageKey: string, itemId: string): { t: number; d: number } | null {
  const id = String(itemId || '').trim();
  if (!id) return null;
  const map = readJsonMap<{ t: number; d: number; at: number }>(storageKey);
  const entry = map[id];
  if (!entry || typeof entry.t !== 'number' || entry.t < 5) return null;
  return { t: entry.t, d: Number(entry.d || 0) };
}

export function clearMediaResumeTime(storageKey: string, itemId: string): void {
  const id = String(itemId || '').trim();
  if (!id) return;
  const map = readJsonMap<unknown>(storageKey);
  if (id in map) {
    delete map[id];
    writeJsonMap(storageKey, map);
  }
}

// #13 PDF resume
export function savePdfResumePage(pdfKey: string, pageNum: number, totalPages = 0): void {
  const id = String(pdfKey || '').trim();
  const page = Math.floor(Number(pageNum) || 0);
  if (!id || page < 1) return;
  const map = readJsonMap<{ p: number; tp: number; at: number }>(PDF_RESUME_STORAGE_KEY);
  map[id] = { p: page, tp: Math.max(0, Math.floor(Number(totalPages) || 0)), at: Date.now() };
  const keys = Object.keys(map);
  if (keys.length > 120) {
    keys.sort((a, b) => (map[a]?.at || 0) - (map[b]?.at || 0));
    keys.slice(0, keys.length - 120).forEach((k) => delete map[k]);
  }
  writeJsonMap(PDF_RESUME_STORAGE_KEY, map);
}

export function readPdfResumePage(pdfKey: string): { p: number; tp: number } | null {
  const id = String(pdfKey || '').trim();
  if (!id) return null;
  const map = readJsonMap<{ p: number; tp: number }>(PDF_RESUME_STORAGE_KEY);
  const entry = map[id];
  if (!entry || !Number.isFinite(entry.p) || entry.p < 2) return null;
  return { p: entry.p, tp: Number(entry.tp || 0) };
}

// #15 Video watch progress
export interface VideoWatchEntry {
  t: number;
  d: number;
  done: boolean;
  at: number;
}

export function saveVideoWatchProgress(videoId: string, currentSec: number, durationSec: number): VideoWatchEntry | null {
  const id = String(videoId || '').trim();
  if (!id || !Number.isFinite(currentSec)) return null;
  const map = readJsonMap<VideoWatchEntry>(VIDEO_PROGRESS_STORAGE_KEY);
  const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : (map[id]?.d || 0);
  const done = Boolean(map[id]?.done) || (dur > 10 && currentSec / dur >= 0.9);
  const entry: VideoWatchEntry = { t: Math.max(0, Math.floor(currentSec)), d: Math.floor(dur), done, at: Date.now() };
  map[id] = entry;
  writeJsonMap(VIDEO_PROGRESS_STORAGE_KEY, map);
  return entry;
}

export function readVideoWatchProgress(videoId: string): VideoWatchEntry | null {
  const id = String(videoId || '').trim();
  if (!id) return null;
  const map = readJsonMap<VideoWatchEntry>(VIDEO_PROGRESS_STORAGE_KEY);
  return map[id] || null;
}

// #3 Audio self-check tone
export function playAudioSelfCheckTone(): boolean {
  try {
    const AudioCtx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playNote = (freq: number, startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.16, now + startOffset + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };
    playNote(523.25, 0, 0.22); // C5
    playNote(659.25, 0.25, 0.28); // E5
    setTimeout(() => { try { ctx.close(); } catch { /* ignore */ } }, 800);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// #5 Key-by-Key Weak Finger Heatmap
// ---------------------------------------------------------------------------
export const KEY_TO_FINGER: Record<string, string> = {
  q: 'L Pinky', a: 'L Pinky', z: 'L Pinky', '1': 'L Pinky',
  w: 'L Ring', s: 'L Ring', x: 'L Ring', '2': 'L Ring',
  e: 'L Middle', d: 'L Middle', c: 'L Middle', '3': 'L Middle',
  r: 'L Index', f: 'L Index', v: 'L Index', t: 'L Index', g: 'L Index', b: 'L Index', '4': 'L Index', '5': 'L Index',
  y: 'R Index', h: 'R Index', n: 'R Index', u: 'R Index', j: 'R Index', m: 'R Index', '6': 'R Index', '7': 'R Index',
  i: 'R Middle', k: 'R Middle', ',': 'R Middle', '8': 'R Middle',
  o: 'R Ring', l: 'R Ring', '.': 'R Ring', '9': 'R Ring',
  p: 'R Pinky', ';': 'R Pinky', '/': 'R Pinky', '0': 'R Pinky', '-': 'R Pinky', "'": 'R Pinky',
  ' ': 'Thumb',
};

export interface WeakKeyHeatmap {
  totalMisses: number;
  keys: Array<{ key: string; finger: string; misses: number }>;
  fingers: Array<{ finger: string; misses: number; sharePct: number }>;
  topKeys: string[];
}

export function computeWeakKeyHeatmap(refText: string, typedText: string, limit = 8): WeakKeyHeatmap {
  const ref = String(refText || '');
  const typed = String(typedText || '');
  if (!ref || !typed) return { totalMisses: 0, keys: [], fingers: [], topKeys: [] };

  const refWords = ref.trim().split(/\s+/).filter(Boolean);
  const typedWords = typed.trim().split(/\s+/).filter(Boolean);
  const pairCount = Math.min(refWords.length, typedWords.length);

  const keyCounts: Record<string, number> = {};
  const fingerCounts: Record<string, number> = {};
  let totalMisses = 0;

  for (let w = 0; w < pairCount; w++) {
    const rw = refWords[w];
    const tw = typedWords[w];
    if (rw === tw) continue;
    const len = Math.min(rw.length, tw.length);
    for (let i = 0; i < len; i++) {
      if (rw[i] !== tw[i]) {
        const ch = rw[i].toLowerCase();
        if (!/[a-z0-9,.;'/\\-]/.test(ch)) continue;
        keyCounts[ch] = (keyCounts[ch] || 0) + 1;
        const finger = KEY_TO_FINGER[ch] || 'Other';
        fingerCounts[finger] = (fingerCounts[finger] || 0) + 1;
        totalMisses += 1;
      }
    }
    if (rw.length > tw.length) {
      const ch = rw[len].toLowerCase();
      if (/[a-z0-9,.;'/\\-]/.test(ch)) {
        keyCounts[ch] = (keyCounts[ch] || 0) + 1;
        const finger = KEY_TO_FINGER[ch] || 'Other';
        fingerCounts[finger] = (fingerCounts[finger] || 0) + 1;
        totalMisses += 1;
      }
    }
  }

  const keys = Object.entries(keyCounts)
    .map(([key, misses]) => ({ key: key.toUpperCase(), finger: KEY_TO_FINGER[key] || 'Other', misses }))
    .sort((a, b) => b.misses - a.misses)
    .slice(0, limit);

  const fingers = Object.entries(fingerCounts)
    .map(([finger, misses]) => ({
      finger,
      misses,
      sharePct: totalMisses > 0 ? Math.round((misses / totalMisses) * 100) : 0,
    }))
    .sort((a, b) => b.misses - a.misses);

  return {
    totalMisses,
    keys,
    fingers,
    topKeys: keys.slice(0, 5).map((k) => k.key.toLowerCase()),
  };
}

// ---------------------------------------------------------------------------
// #7 Read-only Evaluation Rule Comparison Matrix (never mutates rules!)
// ---------------------------------------------------------------------------
export interface EvalRuleComparisonRow {
  ruleKey: string;
  name: string;
  timeLimit: string;
  backspace: string;
  gracePct: string;
  wordFormula: string;
  passing: string;
  punctuation: string;
}

export function buildEvalRuleComparisonRows(
  allRules: Record<string, Record<string, unknown>> | null | undefined,
): EvalRuleComparisonRow[] {
  if (!allRules || typeof allRules !== 'object') return [];
  const seen = new Set<string>();
  const rows: EvalRuleComparisonRow[] = [];

  for (const key of Object.keys(allRules)) {
    if (!key || key === 'default' || key === 'ephemeral_learning_once') continue;
    const r = allRules[key];
    if (!r || typeof r !== 'object') continue;
    const tabType = String(r.tabType || '').toLowerCase();
    if (tabType !== 'typingtest' && !key.toLowerCase().startsWith('typingtest_')) continue;
    const name = String(r.examDisplayName || key.replace(/^typingtest_/i, '').replace(/_/g, ' ')).trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());

    const bsMode = String(r.backspaceMode || 'on').toLowerCase();
    const backspace = bsMode === 'off'
      ? 'Blocked'
      : (bsMode === 'until_space' ? 'Current Word' : (bsMode === 'limited' ? `Limited (${r.backspaceLimit ?? 15})` : 'Allowed'));

    rows.push({
      ruleKey: key,
      name,
      timeLimit: `${Number(r.timeLimit) > 0 ? Number(r.timeLimit) : 10} min`,
      backspace,
      gracePct: `${Number.isFinite(Number(r.ignoreErrorPct)) ? Number(r.ignoreErrorPct) : 5}%`,
      wordFormula: String(r.wordCountRule || '').toLowerCase() === '5stroke' ? '5 Strokes = 1 Word' : '1 Space = 1 Word',
      passing: `${r.passingAccuracy ?? r.passingMarks ?? 85}%`,
      punctuation: String(r.punctRuleMode || 'normal').toLowerCase() === 'strict' ? 'Strict' : 'Standard',
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// #10 CBT Time-Budget Indicator
// ---------------------------------------------------------------------------
export interface CbtTimeBudgetResult {
  avgSecPerAnswered: number;
  targetSecPerRemaining: number;
  status: 'idle' | 'ahead' | 'on-track' | 'tight';
  label: string;
}

export function computeCbtTimeBudget(
  totalQuestions: number,
  answeredCount: number,
  timeLeftSec: number,
  totalDurationSec: number,
): CbtTimeBudgetResult {
  const totalQ = Math.max(0, Math.floor(Number(totalQuestions) || 0));
  const ansQ = Math.max(0, Math.min(totalQ, Math.floor(Number(answeredCount) || 0)));
  const remSec = Math.max(0, Math.floor(Number(timeLeftSec) || 0));
  const durSec = Math.max(remSec, Math.floor(Number(totalDurationSec) || 0));
  if (totalQ === 0 || durSec <= 0) {
    return { avgSecPerAnswered: 0, targetSecPerRemaining: 0, status: 'idle', label: '' };
  }
  const elapsedSec = Math.max(0, durSec - remSec);
  const remQ = Math.max(1, totalQ - ansQ);
  const avgSec = ansQ > 0 ? Math.round(elapsedSec / ansQ) : 0;
  const targetSec = Math.round(remSec / remQ);

  let status: CbtTimeBudgetResult['status'] = 'on-track';
  if (ansQ === 0) status = 'idle';
  else if (targetSec < 25 || (avgSec > 0 && avgSec > targetSec * 1.25)) status = 'tight';
  else if (avgSec > 0 && avgSec <= targetSec * 0.85) status = 'ahead';

  const label = ansQ > 0
    ? `${avgSec}s avg · ${targetSec}s/q left`
    : `${targetSec}s/q budget`;

  return { avgSecPerAnswered: avgSec, targetSecPerRemaining: targetSec, status, label };
}

// ---------------------------------------------------------------------------
// #12 CBT Palette Filter
// ---------------------------------------------------------------------------
export type CbtPaletteFilter = 'all' | 'unanswered' | 'review' | 'answered_review' | 'answered';

export function matchesCbtPaletteFilter(status: string, filter: CbtPaletteFilter): boolean {
  const st = String(status || 'not_visited').toLowerCase();
  if (filter === 'all') return true;
  if (filter === 'unanswered') return st === 'not_visited' || st === 'not_answered';
  if (filter === 'review') return st === 'review' || st === 'answered_review';
  if (filter === 'answered_review') return st === 'answered_review';
  if (filter === 'answered') return st === 'answered' || st === 'answered_review';
  return true;
}

// ---------------------------------------------------------------------------
// #19 Book Restock Watch List
// ---------------------------------------------------------------------------
export function getBookRestockWatchIds(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(BOOK_RESTOCK_WATCH_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((v) => String(v || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function toggleBookRestockWatchId(bookId: string): { watching: boolean; ids: string[] } {
  const clean = String(bookId || '').trim();
  const current = new Set(getBookRestockWatchIds());
  let watching = false;
  if (clean) {
    if (current.has(clean)) {
      current.delete(clean);
      watching = false;
    } else {
      current.add(clean);
      watching = true;
    }
  }
  const ids = Array.from(current);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BOOK_RESTOCK_WATCH_KEY, JSON.stringify(ids));
    }
  } catch {
    // ignore
  }
  return { watching, ids };
}

export function findRestockedWatchedBooks(
  catalog: Array<{ bookId?: string; title?: string; stockQty?: number; hasPhysical?: boolean }>,
  watchedIds: string[],
): Array<{ bookId: string; title: string; stockQty: number }> {
  const watchSet = new Set(watchedIds.map((id) => String(id || '').trim()).filter(Boolean));
  if (watchSet.size === 0 || !Array.isArray(catalog)) return [];
  return catalog
    .filter((b) => watchSet.has(String(b.bookId || '').trim()) && Number(b.stockQty || 0) > 0)
    .map((b) => ({
      bookId: String(b.bookId || '').trim(),
      title: String(b.title || 'Book'),
      stockQty: Number(b.stockQty || 0),
    }));
}

// ---------------------------------------------------------------------------
// #21 Online App Update Detector (zero Service Worker / GitHub Pages native)
// ---------------------------------------------------------------------------
export function extractAppAssetSignature(html: string): string {
  const text = String(html || '');
  const matches = new Set<string>();
  const re = /(?:src|href)=["'](\.?\/?assets\/[^"'?#]+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matches.add(m[1].replace(/^\.\//, ''));
  }
  return Array.from(matches).sort().join('|');
}

// ---------------------------------------------------------------------------
// #23 Admin Pre-Exam Live Test Readiness Checklist
// ---------------------------------------------------------------------------
export interface LiveTestReadinessInput {
  title: string;
  materialId: string;
  materialFound: boolean;
  hasEvalRule: boolean;
  isAudio: boolean;
  audioUrlValid: boolean;
  mailRemainingQuota: number | null;
  reserveQuota?: number;
}

export interface LiveTestReadinessCheck {
  label: string;
  ok: boolean;
  severity: 'ok' | 'warn' | 'fail';
  detail: string;
}

export function evaluateLiveTestReadiness(input: LiveTestReadinessInput): {
  ready: boolean;
  checks: LiveTestReadinessCheck[];
} {
  const reserve = input.reserveQuota ?? 35;
  const checks: LiveTestReadinessCheck[] = [];

  checks.push({
    label: 'Exam Title',
    ok: Boolean(String(input.title || '').trim().length >= 3),
    severity: String(input.title || '').trim().length >= 3 ? 'ok' : 'fail',
    detail: String(input.title || '').trim().length >= 3 ? 'Title is set' : 'Enter a clear title (min 3 characters)',
  });

  checks.push({
    label: 'Linked Material',
    ok: Boolean(input.materialId && input.materialFound),
    severity: input.materialId && input.materialFound ? 'ok' : 'fail',
    detail: input.materialId && input.materialFound ? 'Material found & ready' : 'Select a valid uploaded material',
  });

  checks.push({
    label: 'Evaluation Rule',
    ok: Boolean(input.hasEvalRule),
    severity: input.hasEvalRule ? 'ok' : 'warn',
    detail: input.hasEvalRule ? 'Rule attached' : 'No specific rule selected (will use default)',
  });

  if (input.isAudio) {
    checks.push({
      label: 'Dictation Audio URL',
      ok: Boolean(input.audioUrlValid),
      severity: input.audioUrlValid ? 'ok' : 'fail',
      detail: input.audioUrlValid ? 'Audio link looks valid' : 'Audio URL missing or invalid',
    });
  }

  if (typeof input.mailRemainingQuota === 'number' && input.mailRemainingQuota >= 0) {
    const okQuota = input.mailRemainingQuota > reserve;
    checks.push({
      label: 'Daily Email Quota',
      ok: okQuota,
      severity: okQuota ? 'ok' : 'warn',
      detail: okQuota
        ? `${input.mailRemainingQuota} emails left today`
        : `Low quota (${input.mailRemainingQuota} left; OTP reserve is ${reserve})`,
    });
  }

  return {
    ready: checks.every((c) => c.severity !== 'fail'),
    checks,
  };
}
