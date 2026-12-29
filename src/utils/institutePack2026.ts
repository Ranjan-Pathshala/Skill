/**
 * Pure Logic Helpers for RP Skill | Ranjan Pathshala Online Institute Upgrades (₹0 Stack).
 *
 * Strictly enforces product & security invariants:
 *  - Zero referral system anywhere
 *  - Zero Daily Owner Digest
 *  - Dual-role staff/superadmin exam & ranking participation preserved; only self-approval/self-extension is blocked
 *  - Sheet formula injection sanitization on user-supplied lead/parent/doubt inputs
 */

export const OTP_PRIORITY_DAILY_RESERVE = 25;

export type EmailPriorityKind =
  | 'otp'
  | 'password_reset'
  | 'fee_approval'
  | 'account_lifecycle'
  | 'periodic_report'
  | 'scorecard'
  | 'bulk_alert';

export interface EmailReserveDecision {
  allowed: boolean;
  isPriority: boolean;
  remainingQuota: number;
  reservedFloor: number;
  bulkBudgetAvailable: number;
  reason: string;
}

export function evaluateOtpPriorityEmailReserve(
  remainingDailyQuota: number,
  kind: EmailPriorityKind,
  reservedFloor = OTP_PRIORITY_DAILY_RESERVE,
): EmailReserveDecision {
  const safeRemaining = Math.max(0, Math.floor(Number(remainingDailyQuota) || 0));
  const safeReserve = Math.max(0, Math.floor(Number(reservedFloor) || OTP_PRIORITY_DAILY_RESERVE));
  const isPriority =
    kind === 'otp' ||
    kind === 'password_reset' ||
    kind === 'fee_approval' ||
    kind === 'account_lifecycle';

  const bulkBudgetAvailable = Math.max(0, safeRemaining - safeReserve);

  if (safeRemaining <= 0) {
    return {
      allowed: false,
      isPriority,
      remainingQuota: 0,
      reservedFloor: safeReserve,
      bulkBudgetAvailable: 0,
      reason: 'Daily Gmail quota exhausted. Pending emails remain queued until quota resets.',
    };
  }

  if (isPriority) {
    return {
      allowed: true,
      isPriority: true,
      remainingQuota: safeRemaining,
      reservedFloor: safeReserve,
      bulkBudgetAvailable,
      reason: 'Priority account/OTP/fee approval email allowed using reserved quota.',
    };
  }

  if (bulkBudgetAvailable <= 0) {
    return {
      allowed: false,
      isPriority: false,
      remainingQuota: safeRemaining,
      reservedFloor: safeReserve,
      bulkBudgetAvailable: 0,
      reason: `Remaining ${safeRemaining} email(s) reserved exclusively for student OTP, password reset, and fee approval notices.`,
    };
  }

  return {
    allowed: true,
    isPriority: false,
    remainingQuota: safeRemaining,
    reservedFloor: safeReserve,
    bulkBudgetAvailable,
    reason: `Up to ${bulkBudgetAvailable} non-priority email(s) can be sent while keeping ${safeReserve} reserved for OTP/reset.`,
  };
}

export interface SheetBloatAssessment {
  level: 'ok' | 'warning' | 'critical';
  headline: string;
  warnings: string[];
  recommendedAction: string;
}

export function evaluateSheetBloatWarning(counts: {
  testHistoryRows?: number;
  activityLogsRows?: number;
  driveProofCount?: number;
}): SheetBloatAssessment {
  const th = Math.max(0, Math.floor(Number(counts.testHistoryRows) || 0));
  const al = Math.max(0, Math.floor(Number(counts.activityLogsRows) || 0));
  const dp = Math.max(0, Math.floor(Number(counts.driveProofCount) || 0));

  const warnings: string[] = [];
  let level: 'ok' | 'warning' | 'critical' = 'ok';

  if (th >= 18000) {
    level = 'critical';
    warnings.push(`TEST_HISTORY has ${th.toLocaleString('en-US')} rows (near Apps Script latency ceiling).`);
  } else if (th >= 10000) {
    level = level === 'ok' ? 'warning' : level;
    warnings.push(`TEST_HISTORY reached ${th.toLocaleString('en-US')} rows.`);
  }

  if (al >= 18000) {
    level = 'critical';
    warnings.push(`ACTIVITY_LOGS has ${al.toLocaleString('en-US')} rows.`);
  } else if (al >= 10000) {
    level = level === 'ok' ? 'warning' : level;
    warnings.push(`ACTIVITY_LOGS reached ${al.toLocaleString('en-US')} rows.`);
  }

  if (dp >= 1500) {
    if (level === 'ok') level = 'warning';
    warnings.push(`${dp.toLocaleString('en-US')} verified payment screenshot files are stored on Drive.`);
  }

  if (level === 'critical') {
    return {
      level,
      headline: 'Archive Recommended — High Sheet Row Volume',
      warnings,
      recommendedAction: 'Export CSV backup and trim old activity logs / verified Drive proof images older than 90 days.',
    };
  }
  if (level === 'warning') {
    return {
      level,
      headline: 'Early Sheet Growth Notice',
      warnings,
      recommendedAction: 'Schedule periodic CSV archive + clean verified proof files older than 180 days to keep portal fast.',
    };
  }
  return {
    level: 'ok',
    headline: 'Sheet Volume Healthy',
    warnings: [],
    recommendedAction: 'No cleanup needed yet.',
  };
}

export interface UpiProofPrecheckInput {
  utr: string;
  fileSizeBytes?: number;
  fileName?: string;
  mimeType?: string;
  knownExistingUtrs?: ReadonlyArray<string>;
}

export interface UpiProofPrecheckResult {
  valid: boolean;
  normalizedUtr: string;
  error: string;
  warning: string;
}

export function validateUpiPaymentProofPrecheck(input: UpiProofPrecheckInput): UpiProofPrecheckResult {
  const rawUtr = String(input.utr || '').trim().toUpperCase();
  const alnumUtr = rawUtr.replace(/[^A-Z0-9]/g, '');
  const digitsOnly = rawUtr.replace(/\D/g, '');

  if (!alnumUtr) {
    return {
      valid: false,
      normalizedUtr: '',
      error: 'Enter the 12-digit UPI Transaction ID / UTR reference number.',
      warning: '',
    };
  }

  const normalized = digitsOnly.length === alnumUtr.length ? digitsOnly : alnumUtr;

  if (normalized.length < 10 || normalized.length > 22) {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: 'UPI Reference / UTR must be 12 digits (or 10–22 characters for IMPS/NEFT).',
      warning: '',
    };
  }

  if (/^(.)\1+$/.test(normalized) || normalized === '123456789012' || normalized === '012345678901') {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: 'Enter the actual 12-digit UTR shown on your UPI app receipt (placeholder sequence rejected).',
      warning: '',
    };
  }

  const existingSet = new Set(
    (input.knownExistingUtrs || [])
      .map((u) => String(u || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
      .filter(Boolean),
  );
  if (existingSet.has(normalized)) {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: `UTR ${normalized} was already submitted earlier. Check your payment history instead of paying twice.`,
      warning: '',
    };
  }

  const size = Number(input.fileSizeBytes || 0);
  const mime = String(input.mimeType || '').toLowerCase();
  const fileName = String(input.fileName || '').toLowerCase();

  if (mime && !mime.startsWith('image/') && !fileName.match(/\.(png|jpe?g|webp|gif)$/)) {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: 'Upload an image screenshot (JPG, PNG, or WebP) of your UPI payment confirmation.',
      warning: '',
    };
  }

  if (size > 0 && size < 8192) {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: 'Selected screenshot is too small/blank (< 8 KB). Please upload a clear full-screen payment screenshot.',
      warning: '',
    };
  }

  if (size > 10 * 1024 * 1024) {
    return {
      valid: false,
      normalizedUtr: normalized,
      error: 'Screenshot file is over 10 MB. Please choose a standard phone screenshot.',
      warning: '',
    };
  }

  const warning =
    digitsOnly.length === alnumUtr.length && digitsOnly.length !== 12
      ? 'Note: Standard PhonePe/GPay/Paytm UPI UTR numbers are usually 12 digits.'
      : '';

  return {
    valid: true,
    normalizedUtr: normalized,
    error: '',
    warning,
  };
}

export function sanitizeSheetFormulaText(raw: unknown, maxLen = 400): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen);
  if (!s) return '';
  return /^[=+\-@]/.test(s) ? `'${s}` : s;
}

export type AdmissionLeadStatus = 'New' | 'Called' | 'Trial Assigned' | 'Enrolled' | 'Closed';

export interface SanitizedLeadSubmission {
  valid: boolean;
  error: string;
  name: string;
  mobile: string;
  email: string;
  targetGoal: string;
  preferredSlot: string;
  note: string;
}

export function sanitizeLeadSubmission(input: {
  name?: string;
  mobile?: string;
  email?: string;
  targetGoal?: string;
  preferredSlot?: string;
  note?: string;
}): SanitizedLeadSubmission {
  const name = sanitizeSheetFormulaText(input.name, 80).replace(/^'/, '');
  const mobileDigits = String(input.mobile || '').replace(/\D/g, '').slice(-10);
  const email = String(input.email || '').trim().toLowerCase().slice(0, 120);
  const targetGoal = sanitizeSheetFormulaText(input.targetGoal || 'SSC Steno / Typing Batch', 80);
  const preferredSlot = sanitizeSheetFormulaText(input.preferredSlot || 'Flexible', 60);
  const note = sanitizeSheetFormulaText(input.note || '', 300);

  if (name.length < 2) {
    return {
      valid: false,
      error: 'Please enter your full name (at least 2 characters).',
      name,
      mobile: mobileDigits,
      email,
      targetGoal,
      preferredSlot,
      note,
    };
  }
  if (!/^[6-9]\d{9}$/.test(mobileDigits)) {
    return {
      valid: false,
      error: 'Please enter a valid 10-digit Indian mobile number.',
      name,
      mobile: mobileDigits,
      email,
      targetGoal,
      preferredSlot,
      note,
    };
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      valid: false,
      error: 'Please enter a valid email address or leave email blank.',
      name,
      mobile: mobileDigits,
      email,
      targetGoal,
      preferredSlot,
      note,
    };
  }

  return {
    valid: true,
    error: '',
    name: /^[=+\-@]/.test(name) ? `'${name}` : name,
    mobile: mobileDigits,
    email,
    targetGoal,
    preferredSlot,
    note,
  };
}

export function validateParentProgressPin(rawPin: unknown): { valid: boolean; pin: string; error: string } {
  const pin = String(rawPin || '').replace(/\D/g, '').slice(0, 4);
  if (!/^\d{4}$/.test(pin)) {
    return { valid: false, pin: '', error: 'Parent PIN must be exactly 4 digits (e.g. 4829).' };
  }
  if (/^(\d)\1{3}$/.test(pin) || pin === '1234' || pin === '4321') {
    return { valid: false, pin: '', error: 'Choose a non-trivial 4-digit PIN (avoid 0000 or 1234).' };
  }
  return { valid: true, pin, error: '' };
}

export interface RenewalCountdownInfo {
  urgency: 'none' | 'ok' | '7d' | '3d' | '1d' | 'expired';
  daysRemaining: number | null;
  expiryIso: string;
  headline: string;
  ctaLabel: string;
}

export function computeRenewalCountdown(
  expiryDateStr: unknown,
  nowMs: number = Date.now(),
): RenewalCountdownInfo {
  const raw = String(expiryDateStr || '').trim();
  if (!raw) {
    return { urgency: 'none', daysRemaining: null, expiryIso: '', headline: '', ctaLabel: '' };
  }
  const parsed = new Date(raw.includes('T') ? raw : `${raw}T23:59:59`);
  if (Number.isNaN(parsed.getTime())) {
    return { urgency: 'none', daysRemaining: null, expiryIso: '', headline: '', ctaLabel: '' };
  }
  const diffDays = Math.ceil((parsed.getTime() - nowMs) / (1000 * 60 * 60 * 24));
  const iso = parsed.toISOString().slice(0, 10);

  if (diffDays < 0) {
    return {
      urgency: 'expired',
      daysRemaining: diffDays,
      expiryIso: iso,
      headline: `Batch access expired on ${iso}. Renew immediately to resume paid tests.`,
      ctaLabel: 'Renew Same Batch Now',
    };
  }
  if (diffDays <= 1) {
    return {
      urgency: '1d',
      daysRemaining: diffDays,
      expiryIso: iso,
      headline: diffDays === 0 ? 'Last day of active batch validity!' : 'Only 1 day left in your active batch!',
      ctaLabel: 'Renew Before Expiry',
    };
  }
  if (diffDays <= 3) {
    return {
      urgency: '3d',
      daysRemaining: diffDays,
      expiryIso: iso,
      headline: `${diffDays} days remaining on your batch plan (ends ${iso}).`,
      ctaLabel: 'Quick Renew Same Batch',
    };
  }
  if (diffDays <= 7) {
    return {
      urgency: '7d',
      daysRemaining: diffDays,
      expiryIso: iso,
      headline: `Renewal Reminder: ${diffDays} days remaining (expires ${iso}).`,
      ctaLabel: 'Renew Early (1-Tap UPI)',
    };
  }
  return {
    urgency: 'ok',
    daysRemaining: diffDays,
    expiryIso: iso,
    headline: `Active through ${iso} (${diffDays} days remaining).`,
    ctaLabel: 'Extend Plan',
  };
}

export function isAnnouncementTickerActiveNow(
  banner: { active?: boolean; message?: string; startAt?: string; endAt?: string },
  nowMs: number = Date.now(),
): boolean {
  if (!banner || !banner.active) return false;
  if (!String(banner.message || '').trim()) return false;
  const parseTs = (val?: string): number | null => {
    const s = String(val || '').trim();
    if (!s) return null;
    const ms = Date.parse(s);
    return Number.isFinite(ms) ? ms : null;
  };
  const startMs = parseTs(banner.startAt);
  const endMs = parseTs(banner.endAt);
  if (startMs !== null && nowMs < startMs) return false;
  if (endMs !== null && nowMs > endMs) return false;
  return true;
}

export interface StreakGraceResult {
  streakDays: number;
  graceDaysUsedThisMonth: number;
  graceMaxPerMonth: number;
  graceBridgedDate: string | null;
  holidayBridgedDates: string[];
}

export function computeStreakWithGraceAndHolidays(input: {
  practiceDates: ReadonlyArray<string>;
  holidayDates?: ReadonlyArray<string>;
  todayIso: string;
}): StreakGraceResult {
  const practiceSet = new Set(
    (input.practiceDates || []).map((d) => String(d || '').trim().slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  const holidaySet = new Set(
    (input.holidayDates || []).map((d) => String(d || '').trim().slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
  );
  const todayIso = String(input.todayIso || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIso) || practiceSet.size === 0) {
    return {
      streakDays: 0,
      graceDaysUsedThisMonth: 0,
      graceMaxPerMonth: 1,
      graceBridgedDate: null,
      holidayBridgedDates: [],
    };
  }

  const currentMonthPrefix = todayIso.slice(0, 7);
  let cursorMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!practiceSet.has(todayIso)) {
    const yesterdayIso = new Date(cursorMs - 86400000).toISOString().slice(0, 10);
    if (practiceSet.has(yesterdayIso) || holidaySet.has(yesterdayIso)) {
      cursorMs -= 86400000;
    } else {
      return {
        streakDays: 0,
        graceDaysUsedThisMonth: 0,
        graceMaxPerMonth: 1,
        graceBridgedDate: null,
        holidayBridgedDates: [],
      };
    }
  }

  let streakDays = 0;
  let graceUsed = 0;
  let graceBridgedDate: string | null = null;
  const holidayBridgedDates: string[] = [];

  for (let guard = 0; guard < 366; guard++) {
    const iso = new Date(cursorMs).toISOString().slice(0, 10);
    if (practiceSet.has(iso)) {
      streakDays += 1;
      cursorMs -= 86400000;
      continue;
    }
    if (holidaySet.has(iso)) {
      holidayBridgedDates.push(iso);
      cursorMs -= 86400000;
      continue;
    }
    if (iso.startsWith(currentMonthPrefix) && graceUsed < 1) {
      graceUsed += 1;
      graceBridgedDate = iso;
      cursorMs -= 86400000;
      continue;
    }
    break;
  }

  return {
    streakDays,
    graceDaysUsedThisMonth: graceUsed,
    graceMaxPerMonth: 1,
    graceBridgedDate,
    holidayBridgedDates,
  };
}

export interface OnboardingChecklistStep {
  id: string;
  label: string;
  done: boolean;
  actionTab?: string;
}

export function resolveGuidedOnboardingSteps(ctx: {
  isStaff: boolean;
  hasTargetGoal: boolean;
  testsAttemptedCount: number;
  hasParentPin: boolean;
  hasWeakDrill: boolean;
  hasDutyCheckedIn: boolean;
  hasHandledQueueOrMonitor: boolean;
}): { roleLabel: 'Staff' | 'Student'; completedCount: number; totalCount: number; steps: OnboardingChecklistStep[] } {
  if (ctx.isStaff) {
    const steps: OnboardingChecklistStep[] = [
      { id: 'staff-duty', label: 'Check-in Duty / Desk Shift on Dashboard', done: Boolean(ctx.hasDutyCheckedIn), actionTab: 'dashboard' },
      { id: 'staff-queue', label: 'Open Assigned Admin Queue or Batch Monitor Hub', done: Boolean(ctx.hasHandledQueueOrMonitor), actionTab: 'admin' },
      { id: 'staff-practice', label: 'Attempt or Preview 1 Skill / CBT Test (Staff eligible for Ranks)', done: ctx.testsAttemptedCount > 0, actionTab: 'typingtest' },
      { id: 'staff-profile', label: 'Verify Profile & Keyboard Readiness', done: Boolean(ctx.hasTargetGoal), actionTab: 'profile' },
    ];
    const completedCount = steps.filter((s) => s.done).length;
    return { roleLabel: 'Staff', completedCount, totalCount: steps.length, steps };
  }

  const steps: OnboardingChecklistStep[] = [
    { id: 'stu-profile', label: 'Complete Target Exam / Profile Details', done: Boolean(ctx.hasTargetGoal), actionTab: 'profile' },
    { id: 'stu-test', label: 'Complete 1st Typing, Audio Steno, or CBT Test', done: ctx.testsAttemptedCount > 0, actionTab: 'typingtest' },
    { id: 'stu-weak', label: 'Practice Weak Words or Outline Tracker', done: Boolean(ctx.hasWeakDrill), actionTab: 'words' },
    { id: 'stu-pin', label: 'Set 4-Digit Parent Progress Check PIN (optional safety)', done: Boolean(ctx.hasParentPin), actionTab: 'profile' },
  ];
  const completedCount = steps.filter((s) => s.done).length;
  return { roleLabel: 'Student', completedCount, totalCount: steps.length, steps };
}

export function slicePaginatedRows<T>(
  rows: ReadonlyArray<T>,
  page: number,
  pageSize = 25,
): {
  items: T[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
} {
  const safeList = Array.isArray(rows) ? rows : [];
  const safeSize = Math.max(1, Math.min(200, Math.floor(Number(pageSize) || 25)));
  const totalItems = safeList.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const startIndex = (safePage - 1) * safeSize;
  const endIndex = Math.min(totalItems, startIndex + safeSize);
  return {
    items: safeList.slice(startIndex, endIndex),
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
  };
}
