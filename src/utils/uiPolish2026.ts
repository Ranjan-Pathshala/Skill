/**
 * RP Skill | Ranjan Pathshala — Pure UI Polish Helpers (2026)
 * Zero DOM dependencies so every helper is unit-testable under `node:test`.
 */

export interface CanonicalFeatureEntry {
  id: string;
  full: string;
  short: string;
}

export const CANONICAL_FEATURE_NAMES: Record<string, CanonicalFeatureEntry> = {
  dashboard: { id: 'dashboard', full: 'Dashboard', short: 'Home' },
  livetests: { id: 'livetests', full: 'Live Tests', short: 'Live Tests' },
  audio: { id: 'audio', full: 'Stenography Test', short: 'Steno' },
  typingtest: { id: 'typingtest', full: 'Daily Typing Test', short: 'Typing' },
  learningtyping: { id: 'learningtyping', full: 'Typing for Beginners', short: 'Learn Typing' },
  cbttest: { id: 'cbttest', full: 'CBT Mock Test', short: 'CBT' },
  test: { id: 'test', full: 'Results & History', short: 'Results' },
  pdf: { id: 'pdf', full: 'PDF Notes', short: 'PDFs' },
  videocourse: { id: 'videocourse', full: 'Video Courses', short: 'Videos' },
  pitman: { id: 'pitman', full: 'Pitman Shorthand', short: 'Pitman' },
  words: { id: 'words', full: 'Hard Words & Outlines', short: 'Outlines' },
  books: { id: 'books', full: 'Book Store', short: 'Books' },
  batchhub: { id: 'batchhub', full: 'Batch Monitor & Communication', short: 'Batch Chat' },
  'attendance-matrix': { id: 'attendance-matrix', full: 'Attendance', short: 'Attendance' },
  'batch-leaderboard': { id: 'batch-leaderboard', full: 'Batch Leaderboard', short: 'Leaderboard' },
  feedback: { id: 'feedback', full: 'Help Desk & Contacts', short: 'Help Desk' },
  'scheduled-alerts': { id: 'scheduled-alerts', full: 'Alerts & Telegram', short: 'Alerts' },
  'planner-goals': { id: 'planner-goals', full: 'Study Planner & Goals', short: 'Planner' },
  profile: { id: 'profile', full: 'Profile & Settings', short: 'Profile' },
};

export function getCanonicalFeatureLabel(id: string, variant: 'full' | 'short' = 'full'): string {
  const key = String(id || '').trim().toLowerCase();
  const entry = CANONICAL_FEATURE_NAMES[key];
  if (!entry) return String(id || '').trim();
  return variant === 'short' ? entry.short : entry.full;
}

export interface MobileBottomNavItem {
  id: string;
  label: string;
  icon: string;
  tab: string;
  matchTabs: string[];
}

export const STUDENT_MOBILE_BOTTOM_NAV: readonly MobileBottomNavItem[] = [
  {
    id: 'home',
    label: 'Home',
    icon: 'fa-solid fa-house',
    tab: 'dashboard',
    matchTabs: ['dashboard', 'planner-goals'],
  },
  {
    id: 'live',
    label: 'Live Tests',
    icon: 'fa-solid fa-tower-broadcast',
    tab: 'livetests',
    matchTabs: ['livetests'],
  },
  {
    id: 'practice',
    label: 'Practice',
    icon: 'fa-solid fa-headphones',
    tab: 'audio',
    matchTabs: ['audio', 'typingtest', 'learningtyping', 'cbttest', 'pitman', 'words', 'pdf', 'videocourse'],
  },
  {
    id: 'results',
    label: 'Results',
    icon: 'fa-solid fa-chart-line',
    tab: 'test',
    matchTabs: ['test', 'batch-leaderboard', 'attendance-matrix'],
  },
] as const;

export function resolveActiveMobileNavId(activeTab: string): string {
  const normalized = String(activeTab || '').trim().toLowerCase();
  if (!normalized) return 'home';
  for (const item of STUDENT_MOBILE_BOTTOM_NAV) {
    if (item.matchTabs.includes(normalized)) return item.id;
  }
  return 'menu';
}

export interface OnboardingTourStep {
  step: number;
  title: string;
  description: string;
  targetTab: string;
  ctaLabel: string;
  icon: string;
  accent: string;
}

export const ONBOARDING_TOUR_STEPS: readonly OnboardingTourStep[] = [
  {
    step: 1,
    title: 'Pick a Dictation or Typing Drill',
    description: 'Start with an English or Hindi shorthand dictation or timed typing test matched to your exam.',
    targetTab: 'audio',
    ctaLabel: 'Open Dictations',
    icon: 'fa-solid fa-headphones',
    accent: 'blue',
  },
  {
    step: 2,
    title: 'Check Speed, Accuracy & Mistakes',
    description: 'Review your WPM, error percentage, and word-by-word comparison after every submitted attempt.',
    targetTab: 'test',
    ctaLabel: 'View Results',
    icon: 'fa-solid fa-chart-line',
    accent: 'emerald',
  },
  {
    step: 3,
    title: 'Join Scheduled Live Tests',
    description: 'Compete on the same timer with your batch and climb the Batch Leaderboard every week.',
    targetTab: 'livetests',
    ctaLabel: 'Explore Live Tests',
    icon: 'fa-solid fa-tower-broadcast',
    accent: 'violet',
  },
] as const;

export interface AdminQueueSummary {
  pendingFees: number;
  openTickets: number;
  pendingOutlines: number;
  scheduledLiveTests: number;
  totalPending: number;
}

function getStatusString(row: unknown): string {
  if (!row || typeof row !== 'object') return '';
  const rec = row as Record<string, unknown>;
  return String(rec.status ?? rec.Status ?? rec.state ?? rec.State ?? '').trim().toLowerCase();
}

function getReplyString(row: unknown): string {
  if (!row || typeof row !== 'object') return '';
  const rec = row as Record<string, unknown>;
  return String(
    rec.reply ??
      rec.Reply ??
      rec.adminReply ??
      rec.AdminReply ??
      rec.answer ??
      rec.Answer ??
      rec.outlineUrl ??
      rec.OutlineURL ??
      ''
  ).trim();
}

function isResolvedStatus(st: string): boolean {
  if (!st) return false;
  return (
    st.includes('approved') ||
    st.includes('verified') ||
    st.includes('paid') ||
    st.includes('resolved') ||
    st.includes('closed') ||
    st.includes('replied') ||
    st.includes('answered') ||
    st.includes('completed') ||
    st.includes('rejected') ||
    st.includes('cancelled') ||
    st.includes('canceled') ||
    st.includes('done')
  );
}

function isPendingFeeStatus(st: string): boolean {
  if (!st) return false;
  if (isResolvedStatus(st)) return false;
  return st.includes('pending') || st.includes('review') || st.includes('submitted') || st.includes('awaiting') || st.includes('verify');
}

function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : [];
}

export function computeAdminActionQueue(
  adminData: Record<string, unknown> | null | undefined,
  extraLiveTests?: unknown[]
): AdminQueueSummary {
  const data = adminData && typeof adminData === 'object' ? adminData : {};

  // 1. Pending fee verifications
  const feeSources = [
    ...asArray(data.pendingFees),
    ...asArray(data.feeLedger),
    ...asArray(data.payments),
    ...asArray(data.feeRequests),
  ];
  const seenFeeIds = new Set<string>();
  let pendingFees = 0;
  for (let i = 0; i < feeSources.length; i++) {
    const item = feeSources[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.id ?? rec.ID ?? rec.ReceiptNo ?? rec.ReceiptID ?? rec.utr ?? rec.UTR ?? `idx_${i}`);
    if (seenFeeIds.has(key)) continue;
    seenFeeIds.add(key);
    const st = getStatusString(rec);
    if (isPendingFeeStatus(st) || (Array.isArray(data.pendingFees) && data.pendingFees.includes(item) && !isResolvedStatus(st))) {
      pendingFees += 1;
    }
  }

  // 2. Open Help Desk tickets
  const ticketSources = [
    ...asArray(data.feedback),
    ...asArray(data.feedbackList),
    ...asArray(data.tickets),
  ];
  const seenTicketIds = new Set<string>();
  let openTickets = 0;
  for (let i = 0; i < ticketSources.length; i++) {
    const item = ticketSources[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.id ?? rec.ID ?? rec.ticketId ?? rec.TicketID ?? `t_${i}`);
    if (seenTicketIds.has(key)) continue;
    seenTicketIds.add(key);
    const st = getStatusString(rec);
    const reply = getReplyString(rec);
    if (isResolvedStatus(st) || Boolean(reply)) continue;
    openTickets += 1;
  }

  // 3. Pending Shorthand Outline requests
  const outlineSources = [
    ...asArray(data.outlineRequests),
    ...asArray(data.wordRequests),
    ...asArray(data.shorthandRequests),
  ];
  const seenOutlineIds = new Set<string>();
  let pendingOutlines = 0;
  for (let i = 0; i < outlineSources.length; i++) {
    const item = outlineSources[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.id ?? rec.ID ?? rec.requestId ?? rec.RequestID ?? `o_${i}`);
    if (seenOutlineIds.has(key)) continue;
    seenOutlineIds.add(key);
    const st = getStatusString(rec);
    const reply = getReplyString(rec);
    if (isResolvedStatus(st) || Boolean(reply)) continue;
    pendingOutlines += 1;
  }

  // 4. Scheduled / active live tests
  const liveSources = [
    ...asArray(data.scheduledLiveTests),
    ...asArray(data.liveTests),
    ...asArray(extraLiveTests),
  ];
  const seenLiveIds = new Set<string>();
  let scheduledLiveTests = 0;
  for (let i = 0; i < liveSources.length; i++) {
    const item = liveSources[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = String(rec.id ?? rec.ID ?? rec.testId ?? rec.TestID ?? rec.title ?? `l_${i}`);
    if (seenLiveIds.has(key)) continue;
    seenLiveIds.add(key);
    const st = getStatusString(rec);
    if (st.includes('completed') || st.includes('ended') || st.includes('cancelled') || st.includes('archived') || st.includes('draft')) {
      continue;
    }
    scheduledLiveTests += 1;
  }

  return {
    pendingFees,
    openTickets,
    pendingOutlines,
    scheduledLiveTests,
    totalPending: pendingFees + openTickets + pendingOutlines,
  };
}

export function buildSkeletonMarkup(rows = 3): string {
  const safeRows = Math.max(1, Math.min(8, Math.floor(Number(rows) || 3)));
  const items: string[] = [];
  for (let i = 0; i < safeRows; i++) {
    items.push(
      `<div class="rp-skeleton-card" aria-hidden="true">` +
        `<div class="rp-skeleton-line is-title"></div>` +
        `<div class="rp-skeleton-line is-mid"></div>` +
        `<div class="rp-skeleton-line is-short"></div>` +
      `</div>`
    );
  }
  return `<div class="rp-skeleton-stack" role="status" aria-live="polite" aria-label="Loading content...">${items.join('')}</div>`;
}
