/**
 * RP Skill | Ranjan Pathshala — Pure Helpers for Command Palette,
 * Portal Data Health Diagnostics, Adaptive Practice Plan & Shortcuts Reference.
 * Zero DOM dependencies for fast Node unit testing.
 */

export interface CommandPaletteItem {
  id: string;
  label: string;
  group: 'Admin Tools' | 'Student Portal' | 'Quick Actions';
  keywords: string;
  icon: string;
  adminOnly?: boolean;
  actionType: 'admin-subtab' | 'tab' | 'action';
  target: string;
}

export const COMMAND_PALETTE_ITEMS: readonly CommandPaletteItem[] = [
  // Quick Actions
  { id: 'act-theme', label: 'Toggle Light / Dark Theme', group: 'Quick Actions', keywords: 'dark light mode theme appearance', icon: 'fa-solid fa-circle-half-stroke', actionType: 'action', target: 'toggle-theme' },
  { id: 'act-contrast', label: 'Toggle High-Contrast Mode', group: 'Quick Actions', keywords: 'accessibility contrast readability', icon: 'fa-solid fa-eye', actionType: 'action', target: 'toggle-high-contrast' },
  { id: 'act-text', label: 'Toggle Larger Reading Text', group: 'Quick Actions', keywords: 'accessibility font size zoom big text', icon: 'fa-solid fa-text-height', actionType: 'action', target: 'toggle-large-text' },
  { id: 'act-print', label: 'Print Current Scorecard / Page', group: 'Quick Actions', keywords: 'print pdf a4 report receipt', icon: 'fa-solid fa-print', actionType: 'action', target: 'print-page' },
  { id: 'act-focus', label: 'Toggle Exam-Day Focus Mode', group: 'Quick Actions', keywords: 'focus exam zen distraction free hide nav', icon: 'fa-solid fa-crosshairs', actionType: 'action', target: 'toggle-focus-mode' },
  { id: 'act-weak-drill', label: '5-Min Weak Words Drill', group: 'Quick Actions', keywords: 'weak vault drill practice missed spelling', icon: 'fa-solid fa-bolt', actionType: 'action', target: 'open-weak-drill' },
  { id: 'act-shortcuts', label: 'Keyboard Shortcuts & Display Settings', group: 'Quick Actions', keywords: 'help keys hotkeys shortcut ?', icon: 'fa-regular fa-keyboard', actionType: 'action', target: 'open-shortcuts' },
  { id: 'act-guide', label: 'Show 3-Step Student Quick Guide', group: 'Quick Actions', keywords: 'tour onboarding tutorial start', icon: 'fa-regular fa-circle-question', actionType: 'action', target: 'show-quick-guide' },

  // Student Portal
  { id: 'tab-dashboard', label: 'Dashboard', group: 'Student Portal', keywords: 'home candidate center overview', icon: 'fa-solid fa-house', actionType: 'tab', target: 'dashboard' },
  { id: 'tab-audio', label: 'Stenography Test', group: 'Student Portal', keywords: 'dictation shorthand audio transcribe', icon: 'fa-solid fa-headphones', actionType: 'tab', target: 'audio' },
  { id: 'tab-typingtest', label: 'Daily Typing Test', group: 'Student Portal', keywords: 'typing speed wpm timed exam', icon: 'fa-solid fa-keyboard', actionType: 'tab', target: 'typingtest' },
  { id: 'tab-learningtyping', label: 'Typing for Beginners', group: 'Student Portal', keywords: 'learn touch typing tutor lessons', icon: 'fa-solid fa-graduation-cap', actionType: 'tab', target: 'learningtyping' },
  { id: 'tab-cbttest', label: 'CBT Mock Test', group: 'Student Portal', keywords: 'mcq quiz objective mock exam', icon: 'fa-solid fa-laptop-code', actionType: 'tab', target: 'cbttest' },
  { id: 'tab-livetests', label: 'Live Tests', group: 'Student Portal', keywords: 'contest scheduled live rank', icon: 'fa-solid fa-tower-broadcast', actionType: 'tab', target: 'livetests' },
  { id: 'tab-test', label: 'Results & History', group: 'Student Portal', keywords: 'scorecard attempts accuracy mistakes', icon: 'fa-solid fa-chart-line', actionType: 'tab', target: 'test' },
  { id: 'tab-batch-leaderboard', label: 'Batch Leaderboard', group: 'Student Portal', keywords: 'rank toppers standings', icon: 'fa-solid fa-trophy', actionType: 'tab', target: 'batch-leaderboard' },
  { id: 'tab-pdf', label: 'PDF Notes', group: 'Student Portal', keywords: 'documents study material downloads', icon: 'fa-solid fa-file-pdf', actionType: 'tab', target: 'pdf' },
  { id: 'tab-videocourse', label: 'Video Courses', group: 'Student Portal', keywords: 'classes lectures youtube tutorials', icon: 'fa-solid fa-video', actionType: 'tab', target: 'videocourse' },
  { id: 'tab-pitman', label: 'Pitman Shorthand', group: 'Student Portal', keywords: 'strokes book exercises', icon: 'fa-solid fa-pen-fancy', actionType: 'tab', target: 'pitman' },
  { id: 'tab-words', label: 'Hard Words & Outlines', group: 'Student Portal', keywords: 'dictionary vocabulary outline doubts', icon: 'fa-solid fa-pen-nib', actionType: 'tab', target: 'words' },
  { id: 'tab-books', label: 'Book Store', group: 'Student Portal', keywords: 'buy ebook printed orders courier', icon: 'fa-solid fa-book-bookmark', actionType: 'tab', target: 'books' },
  { id: 'tab-feedback', label: 'Help Desk & Contacts', group: 'Student Portal', keywords: 'support ticket complaint contact monitor', icon: 'fa-solid fa-headset', actionType: 'tab', target: 'feedback' },
  { id: 'tab-profile', label: 'Profile & Settings', group: 'Student Portal', keywords: 'account password photo batch', icon: 'fa-solid fa-user-gear', actionType: 'tab', target: 'profile' },

  // Admin Tools (17)
  { id: 'adm-content', label: 'Admin: Materials', group: 'Admin Tools', keywords: 'upload edit dictation pdf video', icon: 'fa-solid fa-book-open', adminOnly: true, actionType: 'admin-subtab', target: 'content' },
  { id: 'adm-livetests', label: 'Admin: Live Tests', group: 'Admin Tools', keywords: 'schedule contest exam', icon: 'fa-solid fa-tower-broadcast', adminOnly: true, actionType: 'admin-subtab', target: 'livetests' },
  { id: 'adm-evaluation', label: 'Admin: Scoring Rules', group: 'Admin Tools', keywords: 'mistake limit formula ssc high court', icon: 'fa-solid fa-scale-balanced', adminOnly: true, actionType: 'admin-subtab', target: 'evaluation' },
  { id: 'adm-books', label: 'Admin: Book Store', group: 'Admin Tools', keywords: 'ebook courier orders tracking', icon: 'fa-solid fa-book-bookmark', adminOnly: true, actionType: 'admin-subtab', target: 'books' },
  { id: 'adm-subtabs', label: 'Admin: Categories & Tabs', group: 'Admin Tools', keywords: 'rename hide tabs subtabs', icon: 'fa-solid fa-sliders', adminOnly: true, actionType: 'admin-subtab', target: 'subtabs' },
  { id: 'adm-users', label: 'Admin: Students & Roles', group: 'Admin Tools', keywords: 'accounts staff permissions block', icon: 'fa-solid fa-users-gear', adminOnly: true, actionType: 'admin-subtab', target: 'users' },
  { id: 'adm-fees', label: 'Admin: Fees & Batches', group: 'Admin Tools', keywords: 'payments invoice verify utr receipt', icon: 'fa-solid fa-indian-rupee-sign', adminOnly: true, actionType: 'admin-subtab', target: 'fees' },
  { id: 'adm-attendance', label: 'Admin: Attendance', group: 'Admin Tools', keywords: 'daily practice matrix present absent', icon: 'fa-solid fa-calendar-check', adminOnly: true, actionType: 'admin-subtab', target: 'attendance-matrix' },
  { id: 'adm-leaderboard', label: 'Admin: Batch Leaderboard', group: 'Admin Tools', keywords: 'rankings toppers scores', icon: 'fa-solid fa-trophy', adminOnly: true, actionType: 'admin-subtab', target: 'leaderboard' },
  { id: 'adm-alerts', label: 'Admin: Alerts & Telegram', group: 'Admin Tools', keywords: 'email notifications scheduled reports', icon: 'fa-solid fa-bell', adminOnly: true, actionType: 'admin-subtab', target: 'scheduled-alerts' },
  { id: 'adm-batch', label: 'Admin: Batch Monitor & Chat', group: 'Admin Tools', keywords: 'notices discussion copy checking', icon: 'fa-solid fa-comments', adminOnly: true, actionType: 'admin-subtab', target: 'batch-discussion' },
  { id: 'adm-feedback', label: 'Admin: Help Desk Tickets', group: 'Admin Tools', keywords: 'reply support student queries', icon: 'fa-solid fa-headset', adminOnly: true, actionType: 'admin-subtab', target: 'feedback-admin' },
  { id: 'adm-outlines', label: 'Admin: Outline Replies', group: 'Admin Tools', keywords: 'shorthand requests doubts', icon: 'fa-solid fa-pen-nib', adminOnly: true, actionType: 'admin-subtab', target: 'outline-replies' },
  { id: 'adm-banner', label: 'Admin: Notices & Banners', group: 'Admin Tools', keywords: 'announcement popup maintenance', icon: 'fa-solid fa-bullhorn', adminOnly: true, actionType: 'admin-subtab', target: 'banner' },
  { id: 'adm-logs', label: 'Admin: Security & Logs', group: 'Admin Tools', keywords: 'audit login alerts history', icon: 'fa-solid fa-file-shield', adminOnly: true, actionType: 'admin-subtab', target: 'logs' },
  { id: 'adm-ops', label: 'Admin: Online Ops', group: 'Admin Tools', keywords: 'shifts bulk csv sharing alerts', icon: 'fa-solid fa-globe', adminOnly: true, actionType: 'admin-subtab', target: 'enterprise-ops' },
  { id: 'adm-power', label: 'Admin: Power Suite', group: 'Admin Tools', keywords: 'health diagnostics errors duplicates trash', icon: 'fa-solid fa-toolbox', adminOnly: true, actionType: 'admin-subtab', target: 'power-suite' },
  { id: 'adm-json-backup', label: 'Export Portal JSON Backup', group: 'Admin Tools', keywords: 'backup download export sheets users orders json', icon: 'fa-solid fa-download', adminOnly: true, actionType: 'action', target: 'export-json-backup' },
] as const;

export function filterCommandPaletteItems(
  items: readonly CommandPaletteItem[],
  query: string,
  includeAdmin = true
): CommandPaletteItem[] {
  const q = String(query || '').trim().toLowerCase();
  const allowed = includeAdmin ? items : items.filter((item) => !item.adminOnly);
  if (!q) return allowed.slice(0, 24);
  const terms = q.split(/\s+/).filter(Boolean);
  const scored: Array<{ item: CommandPaletteItem; score: number }> = [];
  for (const item of allowed) {
    const lbl = item.label.toLowerCase();
    const hay = `${lbl} ${item.group.toLowerCase()} ${item.keywords.toLowerCase()}`;
    if (!terms.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (lbl === q) score += 100;
    else if (lbl.startsWith(q)) score += 60;
    else if (lbl.includes(q)) score += 35;
    if (item.group === 'Quick Actions') score += 5;
    scored.push({ item, score });
  }
  scored.sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label));
  return scored.slice(0, 20).map((s) => s.item);
}

export interface DuplicateEmailDetail {
  email: string;
  count: number;
}

export interface MissingMediaDetail {
  id: string;
  title: string;
  type: string;
}

export interface PortalDataHealthReport {
  duplicateEmails: number;
  missingMediaCount: number;
  totalUsers: number;
  totalMaterials: number;
  status: 'healthy' | 'attention';
  notes: string[];
  duplicateEmailDetails: DuplicateEmailDetail[];
  missingMediaDetails: MissingMediaDetail[];
}

export function analyzePortalDataHealth(
  adminData: Record<string, unknown> | null | undefined,
  globalData?: Record<string, unknown> | null | undefined
): PortalDataHealthReport {
  const adm = adminData && typeof adminData === 'object' ? adminData : {};
  const glb = globalData && typeof globalData === 'object' ? globalData : {};

  const users = Array.isArray(adm.users) ? (adm.users as Array<Record<string, unknown>>) : [];
  const emailCounts = new Map<string, number>();
  for (const u of users) {
    if (!u || typeof u !== 'object') continue;
    const email = String(u.email ?? u.Email ?? '').trim().toLowerCase();
    if (!email) continue;
    emailCounts.set(email, (emailCounts.get(email) || 0) + 1);
  }
  let duplicateEmails = 0;
  const duplicateEmailDetails: DuplicateEmailDetail[] = [];
  for (const [email, count] of emailCounts.entries()) {
    if (count > 1) {
      duplicateEmails += count - 1;
      duplicateEmailDetails.push({ email, count });
    }
  }
  duplicateEmailDetails.sort((a, b) => b.count - a.count || a.email.localeCompare(b.email));

  const matPool: Array<Record<string, unknown>> = [];
  const pushList = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const x of val) {
        if (x && typeof x === 'object') matPool.push(x as Record<string, unknown>);
      }
    }
  };
  pushList(adm.materials);
  pushList(glb.audio);
  pushList(glb.pdf);
  pushList(glb.video);

  let missingMediaCount = 0;
  const missingMediaDetails: MissingMediaDetail[] = [];
  for (const m of matPool) {
    const type = String(m.type ?? m.Type ?? '').toLowerCase();
    if (type.includes('typing') || type.includes('cbt')) continue;
    const url = String(
      m.url ?? m.Url ?? m.URL ?? m.audioUrl ?? m.AudioUrl ?? m.pdfUrl ?? m.PdfUrl ?? m.videoUrl ?? m.VideoUrl ?? m.fileId ?? m.FileID ?? ''
    ).trim();
    if (!url) {
      missingMediaCount += 1;
      if (missingMediaDetails.length < 25) {
        missingMediaDetails.push({
          id: String(m.id ?? m.ID ?? m.materialId ?? '').trim(),
          title: String(m.title ?? m.Title ?? m.name ?? 'Untitled Material').trim() || 'Untitled Material',
          type: type || 'material',
        });
      }
    }
  }

  const notes: string[] = [];
  if (duplicateEmails > 0) notes.push(`${duplicateEmails} duplicate email account(s) found`);
  if (missingMediaCount > 0) notes.push(`${missingMediaCount} material record(s) missing media links`);
  if (users.length >= 4000) notes.push('User sheet nearing high row volume — consider periodic archiving');
  if (notes.length === 0) notes.push('No duplicate emails or broken media records detected in loaded data.');

  return {
    duplicateEmails,
    missingMediaCount,
    totalUsers: users.length,
    totalMaterials: matPool.length,
    status: duplicateEmails > 0 || missingMediaCount > 0 ? 'attention' : 'healthy',
    notes,
    duplicateEmailDetails: duplicateEmailDetails.slice(0, 25),
    missingMediaDetails,
  };
}

export interface AdaptivePracticeSuggestion {
  title: string;
  reason: string;
  targetTab: string;
  ctaLabel: string;
  badge: string;
  accent: 'blue' | 'emerald' | 'amber' | 'violet';
}

export function computeAdaptivePracticeSuggestion(
  history: unknown[] | null | undefined,
  weakVault: unknown[] | null | undefined
): AdaptivePracticeSuggestion {
  const weakCount = Array.isArray(weakVault) ? weakVault.length : 0;
  const attempts = Array.isArray(history) ? (history as Array<Record<string, unknown>>) : [];

  if (attempts.length === 0) {
    return {
      title: 'Start With a Guided Typing Warm-Up',
      reason: 'Complete your first timed drill so RP Skill can personalize daily practice recommendations.',
      targetTab: 'learningtyping',
      ctaLabel: 'Open Typing Tutor',
      badge: 'New Learner',
      accent: 'blue',
    };
  }

  const recent = attempts.slice(0, 5);
  let totalAcc = 0;
  let accSamples = 0;
  let totalWpm = 0;
  let wpmSamples = 0;
  for (const r of recent) {
    if (!r || typeof r !== 'object') continue;
    const acc = Number(r.accuracy ?? r.Accuracy);
    const wpm = Number(r.wpm ?? r.WPM ?? r.netWpm ?? r.speed);
    if (Number.isFinite(acc) && acc >= 0 && acc <= 100) {
      totalAcc += acc;
      accSamples += 1;
    }
    if (Number.isFinite(wpm) && wpm > 0) {
      totalWpm += wpm;
      wpmSamples += 1;
    }
  }
  const avgAcc = accSamples > 0 ? totalAcc / accSamples : 0;
  const avgWpm = wpmSamples > 0 ? totalWpm / wpmSamples : 0;

  if (weakCount >= 10) {
    return {
      title: `Review ${weakCount} Saved Weak Words`,
      reason: 'Clearing recurring spelling and shorthand mistakes gives the fastest accuracy boost before live tests.',
      targetTab: 'words',
      ctaLabel: 'Practice Weak Words',
      badge: 'Accuracy Focus',
      accent: 'amber',
    };
  }
  if (accSamples > 0 && avgAcc < 92) {
    return {
      title: `Focus on Precision (${avgAcc.toFixed(1)}% avg)`,
      reason: 'Slowing slightly on one clean typing drill helps pull errors under SSC / High Court limits.',
      targetTab: 'typingtest',
      ctaLabel: 'Start Precision Drill',
      badge: 'Error Reduction',
      accent: 'emerald',
    };
  }
  if (wpmSamples > 0 && avgWpm >= 35) {
    return {
      title: `Ready for a Live Batch Test (${Math.round(avgWpm)} WPM avg)`,
      reason: 'Your recent pace and accuracy look solid — benchmark against your batch under exam timing.',
      targetTab: 'livetests',
      ctaLabel: 'Join Live Tests',
      badge: 'Exam Ready',
      accent: 'violet',
    };
  }
  return {
    title: 'Build Speed With a Daily Dictation',
    reason: 'One focused shorthand dictation and transcript check each day locks in steady WPM gains.',
    targetTab: 'audio',
    ctaLabel: 'Open Dictations',
    badge: 'Daily Habit',
    accent: 'blue',
  };
}

export interface ShortcutReferenceEntry {
  keys: string;
  description: string;
  scope: string;
}

export const SHORTCUT_REFERENCE_ITEMS: readonly ShortcutReferenceEntry[] = [
  { keys: 'Ctrl + K', description: 'Open global Quick Jump command palette', scope: 'Everywhere' },
  { keys: 'Alt + F', description: 'Toggle distraction-free Exam Focus Mode', scope: 'Everywhere' },
  { keys: '?', description: 'Open Keyboard Shortcuts & Display Settings', scope: 'Everywhere' },
  { keys: '/', description: 'Focus search filter on catalog views', scope: 'Catalogs' },
  { keys: 'Space', description: 'Play or pause shorthand dictation audio', scope: 'Audio' },
  { keys: 'Esc', description: 'Close active modal or dialog safely', scope: 'Everywhere' },
] as const;

export interface WeakVaultDrillResult {
  words: string[];
  passage: string;
  estimatedMinutes: number;
}

export function buildWeakVaultWarmupDrill(weakVault: unknown[] | null | undefined, maxWords = 20): WeakVaultDrillResult {
  const cap = Math.max(5, Math.min(50, Math.floor(maxWords)));
  const items = Array.isArray(weakVault) ? weakVault : [];
  const seen = new Set<string>();
  const words: string[] = [];
  for (const entry of items) {
    let raw = '';
    if (typeof entry === 'string') raw = entry;
    else if (entry && typeof entry === 'object') {
      const rec = entry as Record<string, unknown>;
      raw = String(rec.word ?? rec.Word ?? rec.text ?? rec.term ?? '').trim();
    }
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    words.push(clean);
    if (words.length >= cap) break;
  }
  if (words.length === 0) {
    return {
      words: [],
      passage: '',
      estimatedMinutes: 0,
    };
  }
  // Repeat each word twice in gentle cadence so muscle memory locks in
  const lines = words.map((w) => `${w} ${w}`);
  return {
    words,
    passage: lines.join('  '),
    estimatedMinutes: Math.max(2, Math.min(10, Math.ceil((words.length * 2) / 12))),
  };
}

export interface BatchDigestStats {
  batchName?: string;
  totalStudents: number;
  duplicateEmails: number;
  missingMediaCount: number;
  avgWpm?: number;
  avgAccuracy?: number;
  loggedErrors: number;
}

export function buildBatchProgressDigestText(stats: BatchDigestStats): string {
  const heading = stats.batchName
    ? `RP Skill Online Academy — ${stats.batchName} Health & Progress Digest`
    : 'RP Skill Online Academy — Portal Health & Progress Digest';
  const lines = [
    heading,
    `• Active Loaded Users: ${Math.max(0, Math.floor(stats.totalStudents))}`,
  ];
  if (typeof stats.avgWpm === 'number' && Number.isFinite(stats.avgWpm) && stats.avgWpm > 0) {
    lines.push(`• Average Typing Speed: ${Math.round(stats.avgWpm)} WPM`);
  }
  if (typeof stats.avgAccuracy === 'number' && Number.isFinite(stats.avgAccuracy) && stats.avgAccuracy > 0) {
    lines.push(`• Average Accuracy: ${stats.avgAccuracy.toFixed(1)}%`);
  }
  lines.push(`• Duplicate Email Alerts: ${Math.max(0, Math.floor(stats.duplicateEmails))}`);
  lines.push(`• Missing Media Links: ${Math.max(0, Math.floor(stats.missingMediaCount))}`);
  lines.push(`• Client Runtime Errors: ${Math.max(0, Math.floor(stats.loggedErrors))}`);
  return lines.join('\n');
}

export interface WeakDrillTypingScore {
  wpm: number;
  accuracy: number;
  progressPct: number;
  typedWords: number;
  targetWords: number;
  matchedChars: number;
  totalTypedChars: number;
  completed: boolean;
}

export function scoreWeakDrillTyping(target: string, typed: string, elapsedSec: number): WeakDrillTypingScore {
  const normTarget = String(target || '').replace(/\s+/g, ' ').trim();
  const normTyped = String(typed || '').replace(/\s+/g, ' ').trim();
  const targetWords = normTarget ? normTarget.split(' ').length : 0;
  const typedWords = normTyped ? normTyped.split(' ').length : 0;

  if (!normTarget || !normTyped) {
    return {
      wpm: 0,
      accuracy: 100,
      progressPct: 0,
      typedWords: 0,
      targetWords,
      matchedChars: 0,
      totalTypedChars: 0,
      completed: false,
    };
  }

  const compareLen = Math.min(normTarget.length, normTyped.length);
  let matchedChars = 0;
  for (let i = 0; i < compareLen; i++) {
    if (normTyped[i].toLowerCase() === normTarget[i].toLowerCase()) {
      matchedChars += 1;
    }
  }
  const totalTypedChars = normTyped.length;
  const accuracy = totalTypedChars > 0 ? Math.max(0, Math.min(100, Math.round((matchedChars / totalTypedChars) * 1000) / 10)) : 100;
  const progressPct = Math.max(0, Math.min(100, Math.round((compareLen / normTarget.length) * 100)));
  const minutes = Math.max(elapsedSec, 1) / 60;
  const rawWpm = (matchedChars / 5) / minutes;
  const wpm = Number.isFinite(rawWpm) && rawWpm > 0 ? Math.min(250, Math.round(rawWpm)) : 0;

  return {
    wpm,
    accuracy,
    progressPct,
    typedWords,
    targetWords,
    matchedChars,
    totalTypedChars,
    completed: normTyped.length >= normTarget.length,
  };
}

export function extractCsvEmails(rawText: string): string[] {
  const src = String(rawText || '').trim();
  if (!src) return [];
  const lines = src.split(/\r?\n/);
  const tokens: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cells = trimmed.split(/[,;\t]+/).map((c) => c.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean);
    if (cells.length === 0) continue;
    // Skip obvious CSV header rows that contain no '@'
    const lowerJoined = cells.join(' ').toLowerCase();
    if (tokens.length === 0 && !trimmed.includes('@') && /\b(email|e-mail|mail|student|name|mobile|phone)\b/.test(lowerJoined)) {
      continue;
    }
    const emailCell = cells.find((c) => c.includes('@'));
    if (emailCell) {
      tokens.push(emailCell);
    } else {
      // Preserve single invalid row candidate so preview surfaces malformed lines cleanly
      tokens.push(cells[0]);
    }
  }
  return tokens;
}

export interface CsvDiffPreview {
  added: string[];
  duplicates: string[];
  invalid: string[];
}

export function buildCsvDiffPreview(existingEmails: readonly string[], incomingEmails: readonly string[]): CsvDiffPreview {
  const existing = new Set(existingEmails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean));
  const seenIncoming = new Set<string>();
  const added: string[] = [];
  const duplicates: string[] = [];
  const invalid: string[] = [];
  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  for (const raw of incomingEmails) {
    const clean = String(raw || '').trim().toLowerCase();
    if (!clean || !emailRe.test(clean)) {
      invalid.push(String(raw || '').trim() || '(empty)');
      continue;
    }
    if (existing.has(clean) || seenIncoming.has(clean)) {
      duplicates.push(clean);
      continue;
    }
    seenIncoming.add(clean);
    added.push(clean);
  }
  return { added, duplicates, invalid };
}

export interface StudentStreakStats {
  totalAttempts: number;
  activeDaysTotal: number;
  attemptsLast7Days: number;
  currentStreakDays: number;
}

export function computeStudentStreakAndGoalStats(
  history: unknown[] | null | undefined,
  todayIso?: string
): StudentStreakStats {
  const list = Array.isArray(history) ? (history as Array<Record<string, unknown>>) : [];
  const daySet = new Set<string>();
  const refDay = todayIso && /^\d{4}-\d{2}-\d{2}$/.test(todayIso)
    ? todayIso
    : new Date().toISOString().slice(0, 10);
  const refMs = Date.parse(`${refDay}T00:00:00Z`);
  let attemptsLast7Days = 0;

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const rawDate = String(row.date ?? row.Date ?? row.timestamp ?? row.Timestamp ?? row.createdAt ?? '').trim();
    const m = rawDate.match(/^(\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    const dStr = m[1];
    daySet.add(dStr);
    const dMs = Date.parse(`${dStr}T00:00:00Z`);
    if (Number.isFinite(dMs) && Number.isFinite(refMs)) {
      const diffDays = Math.floor((refMs - dMs) / 86400000);
      if (diffDays >= 0 && diffDays < 7) attemptsLast7Days += 1;
    }
  }

  // Current streak: count consecutive days ending today (or yesterday if no test today yet)
  let streak = 0;
  if (Number.isFinite(refMs)) {
    const startOffset = daySet.has(refDay) ? 0 : 1;
    for (let offset = startOffset; offset < 3650; offset++) {
      const checkIso = new Date(refMs - offset * 86400000).toISOString().slice(0, 10);
      if (daySet.has(checkIso)) streak += 1;
      else break;
    }
  }

  return {
    totalAttempts: list.length,
    activeDaysTotal: daySet.size,
    attemptsLast7Days,
    currentStreakDays: streak,
  };
}

const BACKUP_SENSITIVE_KEY_RE = /(password|passhash|sessiontoken|secret|otp|pinhash|auth|token|privatekey)/i;

function scrubBackupValue(val: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => scrubBackupValue(item, depth + 1));
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (BACKUP_SENSITIVE_KEY_RE.test(k)) continue;
      out[k] = scrubBackupValue(v, depth + 1);
    }
    return out;
  }
  return val;
}

export interface SanitizedPortalBackup {
  app: string;
  schemaVersion: string;
  exportedAtIso: string;
  counts: {
    users: number;
    materials: number;
    feeLedger: number;
    bookOrders: number;
    batches: number;
  };
  data: {
    users: unknown[];
    materials: unknown[];
    feeLedger: unknown[];
    bookOrders: unknown[];
    batches: unknown[];
  };
}

export function buildSanitizedPortalBackup(
  adminData: Record<string, unknown> | null | undefined,
  globalData?: Record<string, unknown> | null | undefined,
  exportedAtIso = new Date().toISOString()
): SanitizedPortalBackup {
  const adm = adminData && typeof adminData === 'object' ? adminData : {};
  const glb = globalData && typeof globalData === 'object' ? globalData : {};

  const pickArr = (val: unknown): unknown[] => (Array.isArray(val) ? (scrubBackupValue(val) as unknown[]) : []);
  const users = pickArr(adm.users);
  const materials = [
    ...pickArr(adm.materials),
    ...pickArr(glb.audio),
    ...pickArr(glb.pdf),
    ...pickArr(glb.video),
  ];
  const feeLedger = pickArr(adm.feeLedger ?? adm.fees);
  const bookOrders = pickArr(adm.bookOrders ?? adm.orders);
  const batches = pickArr(adm.batches ?? glb.batches);

  return {
    app: 'RP Skill | Ranjan Pathshala',
    schemaVersion: '2026.12.26-schema-clean-v4',
    exportedAtIso,
    counts: {
      users: users.length,
      materials: materials.length,
      feeLedger: feeLedger.length,
      bookOrders: bookOrders.length,
      batches: batches.length,
    },
    data: {
      users,
      materials,
      feeLedger,
      bookOrders,
      batches,
    },
  };
}
