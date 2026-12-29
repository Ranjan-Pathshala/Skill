/**
 * Pure, framework-agnostic helpers powering role-aware UX upgrades
 * across all 7 user types in RP Skill | Ranjan Pathshala:
 * Guest, RP-Trial Student, Paid Student, Multi-Batch Member,
 * Batch Monitor, Staff/Sub-Admin, and Owner (Superadmin).
 */

export interface PriorityBannerCandidate {
  id: string;
  priority: number; // Lower number = higher urgency
  label: string;
}

export const DASHBOARD_BANNER_PRIORITY: ReadonlyArray<PriorityBannerCandidate> = Object.freeze([
  { id: 'unverified-email-lock-banner', priority: 1, label: 'Verify Email' },
  { id: 'dashboard-plan-expiry-alert-banner', priority: 2, label: 'Plan Expiry' },
  { id: 'subscription-expiry-reminder-banner', priority: 3, label: 'Renewal Reminder' },
  { id: 'dashboard-free-tier-notice', priority: 4, label: 'Free Tier Notice' },
  { id: 'dashboard-live-test-reminder-banner', priority: 5, label: 'Live Test Alert' },
  { id: 'dashboard-community-invites-banner', priority: 6, label: 'Community Invite' },
  { id: 'dashboard-custom-promo-banner', priority: 7, label: 'Announcement' },
]);

/**
 * Given the IDs of currently eligible/non-empty banners on the Dashboard,
 * picks strictly the single highest-priority banner to stay visible above the hero
 * and returns the remaining banners so they can be tucked behind a compact toggle.
 */
export function selectSinglePriorityBanner(visibleIds: ReadonlyArray<string>): {
  primaryId: string | null;
  secondaryIds: string[];
} {
  const activeSet = new Set(visibleIds.map((id) => String(id || '').trim()).filter(Boolean));
  const ordered = DASHBOARD_BANNER_PRIORITY
    .filter((entry) => activeSet.has(entry.id))
    .sort((a, b) => a.priority - b.priority);

  if (ordered.length === 0) {
    return { primaryId: null, secondaryIds: [] };
  }
  return {
    primaryId: ordered[0].id,
    secondaryIds: ordered.slice(1).map((entry) => entry.id),
  };
}

/**
 * Normalizes legacy internal spellings like "RP-Trail" to consistent user-facing "RP-Trial".
 */
export function normalizeTrialLabel(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str) return 'RP-Trial';
  return str.replace(/rp[\s-]*trail/gi, 'RP-Trial');
}

export interface PlanComparisonRow {
  feature: string;
  trial: string;
  singleBatch: string;
  allAccess: string;
}

export function getPlanComparisonRows(): ReadonlyArray<PlanComparisonRow> {
  return [
    { feature: 'Free Sample Typing & 30s Audio', trial: 'Yes', singleBatch: 'Yes', allAccess: 'Yes' },
    { feature: 'Touch-Typing Beginners & Drills', trial: 'Starter', singleBatch: 'Full', allAccess: 'Full' },
    { feature: 'Audio Dictations (80 / 100 / 120 WPM)', trial: '1 Sample / tab', singleBatch: 'Batch Library', allAccess: 'All Batches' },
    { feature: 'Pitman Shorthand & A–Z Outlines', trial: 'Starter', singleBatch: 'Batch Library', allAccess: 'All Batches' },
    { feature: 'Bilingual CBT Mock Exams', trial: '1 Sample', singleBatch: 'Batch Tests', allAccess: 'All Archives' },
    { feature: 'Video Courses & PDF Magazines', trial: 'Preview', singleBatch: 'Batch Library', allAccess: 'All Batches' },
    { feature: 'Live Contests & Merit Lists', trial: 'All-India Open', singleBatch: 'Open + Batch', allAccess: 'All Contests' },
    { feature: 'Copy Checking & Monitor Support', trial: 'Limited', singleBatch: 'Included', allAccess: 'Priority' },
    { feature: 'Printed Books & eBooks (Courier)', trial: 'Standard Price', singleBatch: 'Member Coupons', allAccess: 'Best Coupons' },
    { feature: 'Mistake Bank & Attendance Streak', trial: 'Included', singleBatch: 'Included', allAccess: 'Included' },
  ];
}

export interface KeyboardShortcutEntry {
  keys: string;
  action: string;
  scope: 'Navigation' | 'General';
}

export function getKeyboardShortcutsList(): ReadonlyArray<KeyboardShortcutEntry> {
  return [
    { keys: 'G then D', action: 'Go to Dashboard', scope: 'Navigation' },
    { keys: 'G then L', action: 'Go to Live Tests & Contests', scope: 'Navigation' },
    { keys: 'G then A', action: 'Go to Stenography (Audio)', scope: 'Navigation' },
    { keys: 'G then T', action: 'Go to Daily Typing Test', scope: 'Navigation' },
    { keys: 'G then C', action: 'Go to Mock Exams (CBT)', scope: 'Navigation' },
    { keys: 'G then R', action: 'Go to Results & History', scope: 'Navigation' },
    { keys: 'G then B', action: 'Go to RP Book Store', scope: 'Navigation' },
    { keys: '/', action: 'Focus Workspace Menu search', scope: 'General' },
    { keys: '?', action: 'Open Keyboard Shortcuts guide', scope: 'General' },
    { keys: 'Esc', action: 'Close open modal or drawer', scope: 'General' },
  ];
}

export type PermissionPresetId = 'content-uploader' | 'fee-support-staff' | 'batch-monitor';

export interface PermissionPresetConfig {
  id: PermissionPresetId;
  label: string;
  description: string;
  adminSubtabs: string[];
  dutyFlags: {
    dutyUploadStaff: boolean;
    dutyMonitorCopy: boolean;
    requireDraftApproval: boolean;
    allowStudentPii: boolean;
    dutyFreeAccess: boolean;
  };
}

export function getPermissionPresetConfig(presetId: PermissionPresetId): PermissionPresetConfig {
  switch (presetId) {
    case 'content-uploader':
      return {
        id: 'content-uploader',
        label: 'Content Uploader',
        description: 'Upload materials, outlines & live drafts (Owner approves before publishing).',
        adminSubtabs: ['content', 'livetests', 'outline-replies'],
        dutyFlags: {
          dutyUploadStaff: true,
          dutyMonitorCopy: false,
          requireDraftApproval: true,
          allowStudentPii: false,
          dutyFreeAccess: false,
        },
      };
    case 'fee-support-staff':
      return {
        id: 'fee-support-staff',
        label: 'Fee & Support Staff',
        description: 'Verify fee proofs, reply to tickets, and manage book courier dispatches.',
        adminSubtabs: ['fees', 'books', 'feedback-admin', 'attendance-matrix'],
        dutyFlags: {
          dutyUploadStaff: false,
          dutyMonitorCopy: false,
          requireDraftApproval: false,
          allowStudentPii: true,
          dutyFreeAccess: false,
        },
      };
    case 'batch-monitor':
      return {
        id: 'batch-monitor',
        label: 'Batch Monitor Helper',
        description: 'Check student shorthand copies, reply to outline doubts & guide batch chat.',
        adminSubtabs: ['batch-discussion', 'outline-replies', 'attendance-matrix'],
        dutyFlags: {
          dutyUploadStaff: false,
          dutyMonitorCopy: true,
          requireDraftApproval: false,
          allowStudentPii: false,
          dutyFreeAccess: false,
        },
      };
  }
}

export interface RecommendedDrillInput {
  lastAudioAccuracy?: number | null;
  lastTypingAccuracy?: number | null;
  lastCbtScorePct?: number | null;
  testsCompleted?: number;
}

export interface RecommendedDrillResult {
  tab: 'learningtyping' | 'typingtest' | 'audio' | 'cbttest';
  title: string;
  reason: string;
}

/**
 * Suggests a single practical next practice drill based on available scores.
 */
export function pickRecommendedDrill(input: RecommendedDrillInput = {}): RecommendedDrillResult {
  const completed = Number(input.testsCompleted || 0);
  if (completed <= 0) {
    return {
      tab: 'typingtest',
      title: 'Start a 5-Min Typing Drill',
      reason: 'Build your baseline WPM and accuracy score today.',
    };
  }

  const candidates: Array<{ tab: RecommendedDrillResult['tab']; score: number; title: string; reason: string }> = [];
  if (typeof input.lastAudioAccuracy === 'number' && Number.isFinite(input.lastAudioAccuracy)) {
    candidates.push({
      tab: 'audio',
      score: input.lastAudioAccuracy,
      title: 'Practice Audio Dictation',
      reason: `Boost your last dictation accuracy (${Math.round(input.lastAudioAccuracy)}%).`,
    });
  }
  if (typeof input.lastTypingAccuracy === 'number' && Number.isFinite(input.lastTypingAccuracy)) {
    candidates.push({
      tab: 'typingtest',
      score: input.lastTypingAccuracy,
      title: 'Run Daily Typing Test',
      reason: `Sharpen your last typing accuracy (${Math.round(input.lastTypingAccuracy)}%).`,
    });
  }
  if (typeof input.lastCbtScorePct === 'number' && Number.isFinite(input.lastCbtScorePct)) {
    candidates.push({
      tab: 'cbttest',
      score: input.lastCbtScorePct,
      title: 'Attempt CBT Mock Exam',
      reason: `Raise your last CBT mock score (${Math.round(input.lastCbtScorePct)}%).`,
    });
  }

  if (candidates.length === 0) {
    return {
      tab: 'audio',
      title: 'Try a Shorthand Dictation',
      reason: 'Keep your speed streak active across modules.',
    };
  }
  candidates.sort((a, b) => a.score - b.score);
  const lowest = candidates[0];
  return { tab: lowest.tab, title: lowest.title, reason: lowest.reason };
}

export interface AdminInboxStatsInput {
  users?: ReadonlyArray<Record<string, unknown>>;
  pendingFees?: number;
  pendingOrders?: number;
  openTickets?: number;
  pendingOutlines?: number;
  activeBatches?: number;
  liveTests?: number;
}

export interface AdminInboxSummary {
  totalUsers: number;
  paidCount: number;
  trialCount: number;
  activeBatches: number;
  pendingFees: number;
  pendingOrders: number;
  openTickets: number;
  pendingOutlines: number;
  liveTests: number;
  totalActionItems: number;
}

/**
 * Computes crisp Owner / Admin Action Inbox totals without mutating source arrays.
 */
export function computeAdminInboxSummary(input: AdminInboxStatsInput = {}): AdminInboxSummary {
  const users = Array.isArray(input.users) ? input.users : [];
  let paidCount = 0;
  let trialCount = 0;

  for (const u of users) {
    const rawRole = String(u?.Role ?? u?.role ?? '').trim().toLowerCase();
    const isTrialToken = (tok: string): boolean => {
      const low = tok.trim().toLowerCase();
      return !low || low === 'rp-trail' || low === 'rp-trial' || low === 'free' || low === 'free tier' || low === '-';
    };
    const batchCandidates: string[] = [];
    const pushBatchTokens = (val: unknown) => {
      if (Array.isArray(val)) {
        val.forEach((v) => {
          const s = String(v || '').trim();
          if (s) batchCandidates.push(s);
        });
      } else if (typeof val === 'string' && val.trim()) {
        val.split(/[,;|]+/).forEach((v) => {
          const s = v.trim();
          if (s) batchCandidates.push(s);
        });
      }
    };
    pushBatchTokens(u?.Batches);
    pushBatchTokens(u?.batches);
    pushBatchTokens(u?.Batch);
    pushBatchTokens(u?.batch);
    pushBatchTokens(u?.BatchName);
    pushBatchTokens(u?.batchName);
    const planStr = String(u?.SubscriptionPlan ?? u?.subscriptionPlan ?? '').trim();
    const hasPaidBatch = batchCandidates.some((t) => !isTrialToken(t));
    const hasPaidPlan = Boolean(planStr) && !isTrialToken(planStr) && planStr.toLowerCase() !== 'superadmin' && planStr.toLowerCase() !== 'admin';
    const isTrial = !hasPaidBatch && !hasPaidPlan;
    if (rawRole === 'member' || (!isTrial && rawRole === 'user') || rawRole === 'monitor' || rawRole === 'batch_monitor') {
      if (!isTrial || rawRole === 'member') paidCount++;
      else trialCount++;
    } else if (isTrial && rawRole !== 'admin' && rawRole !== 'superadmin') {
      trialCount++;
    }
  }

  const pendingFees = Math.max(0, Math.floor(Number(input.pendingFees || 0)));
  const pendingOrders = Math.max(0, Math.floor(Number(input.pendingOrders || 0)));
  const openTickets = Math.max(0, Math.floor(Number(input.openTickets || 0)));
  const pendingOutlines = Math.max(0, Math.floor(Number(input.pendingOutlines || 0)));
  const activeBatches = Math.max(0, Math.floor(Number(input.activeBatches || 0)));
  const liveTests = Math.max(0, Math.floor(Number(input.liveTests || 0)));

  return {
    totalUsers: users.length,
    paidCount,
    trialCount,
    activeBatches,
    pendingFees,
    pendingOrders,
    openTickets,
    pendingOutlines,
    liveTests,
    totalActionItems: pendingFees + pendingOrders + openTickets + pendingOutlines,
  };
}

export interface RawAdminInboxSources {
  feeLedger?: ReadonlyArray<Record<string, unknown>>;
  bookOrders?: ReadonlyArray<Record<string, unknown>>;
  feedback?: ReadonlyArray<Record<string, unknown>>;
  outlineRequests?: ReadonlyArray<Record<string, unknown>>;
  batches?: ReadonlyArray<unknown>;
  liveTests?: ReadonlyArray<unknown>;
}

export interface PendingAdminInboxCounts {
  pendingFees: number;
  pendingOrders: number;
  openTickets: number;
  pendingOutlines: number;
  activeBatches: number;
  liveTests: number;
}

/**
 * Extracts live pending action counts using the exact Google Sheets / portalState schemas.
 */
export function computePendingInboxCountsFromSources(src: RawAdminInboxSources = {}): PendingAdminInboxCounts {
  const feeLedger = Array.isArray(src.feeLedger) ? src.feeLedger : [];
  const bookOrders = Array.isArray(src.bookOrders) ? src.bookOrders : [];
  const feedback = Array.isArray(src.feedback) ? src.feedback : [];
  const outlineRequests = Array.isArray(src.outlineRequests) ? src.outlineRequests : [];
  const batches = Array.isArray(src.batches) ? src.batches : [];
  const liveTests = Array.isArray(src.liveTests) ? src.liveTests : [];

  const pendingFees = feeLedger.filter((f) =>
    /pending|submitted|under\s*review|awaiting/i.test(String(f?.Status ?? f?.status ?? ''))
  ).length;

  const pendingOrders = bookOrders.filter((o) =>
    /pending|paid|processing|refund/i.test(String(o?.Status ?? o?.status ?? ''))
  ).length;

  const openTickets = feedback.filter((t) => {
    const rawResp = String(t?.AdminResponse ?? t?.adminResponse ?? t?.response ?? t?.Reply ?? t?.reply ?? '').trim();
    const hasResp = Boolean(rawResp && rawResp !== '-');
    const st = String(t?.TicketStatus ?? t?.ticketStatus ?? t?.Status ?? t?.status ?? '').trim().toLowerCase();
    if (st === 'resolved' || st === 'closed' || st === 'answered' || st === 'done') return false;
    if (st === 'in progress' || st === 'pending review' || st === 'reviewing' || st === 'working') return true;
    return !hasResp;
  }).length;

  const pendingOutlines = outlineRequests.filter((r) => {
    const st = String(r?.status ?? r?.Status ?? '').trim().toLowerCase();
    const note = String(r?.answerNote ?? r?.AdminResponse ?? '').trim();
    const answered = st.includes('answered') || st.includes('resolved') || Boolean(note && note !== '-');
    return !answered;
  }).length;

  return {
    pendingFees,
    pendingOrders,
    openTickets,
    pendingOutlines,
    activeBatches: batches.length,
    liveTests: liveTests.length,
  };
}

