/**
 * Online-Only & Zero-Cost Operations Helpers for RP Skill | Ranjan Pathshala.
 *
 * Includes:
 *  - Support ticket ID formatting, status normalization, SLA computation & canned replies
 *  - Online live class normalization, safe URL sanitization & batch scoping
 *  - Suspicious account sharing detection & staff accountability summary
 *  - Searchable online FAQs, plan expiry reminders & student onboarding checklist
 *  - Staff permission expiry (`PERM_EXPIRY=YYYY-MM-DD`), PII masking, Indian UTR/PIN
 *    validation, HTTPS-only packing proof links, bilingual `wa.me` click-to-chat links,
 *    monthly offline backup reminder, and self-action conflict guard.
 */

export interface SupportCannedReply {
  id: string;
  label: string;
  text: string;
}

export const CANNED_SUPPORT_REPLIES: ReadonlyArray<SupportCannedReply> = [
  {
    id: 'fee-check',
    label: 'Fee Check',
    text: 'Thank you for contacting RP Skill Support. We are verifying your payment reference / UTR and will update your batch access shortly.',
  },
  {
    id: 'reupload-utr',
    label: 'Reshare UTR',
    text: 'We could not match the submitted screenshot/UTR. Please reply with your clear 12-digit UPI UTR number and payment screenshot.',
  },
  {
    id: 'book-dispatch',
    label: 'Book Dispatch',
    text: 'Your printed book order is packed for dispatch. Tracking details will appear inside My Orders as soon as the courier scans your parcel.',
  },
  {
    id: 'audio-tip',
    label: 'Audio Playback',
    text: 'Please refresh once, ensure stable internet, and try switching playback speed or opening the lesson in Chrome for smooth audio.',
  },
  {
    id: 'resolved-close',
    label: 'Resolved',
    text: 'Your issue has been resolved and verified from our side. Please refresh your portal and reply here if you need anything else.',
  },
];

export interface OnlineFaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
}

export const DEFAULT_ONLINE_FAQS: ReadonlyArray<OnlineFaqItem> = [
  {
    id: 'faq-trial',
    category: 'Account',
    question: 'Is the RP-Trial account free without expiry?',
    answer: 'Yes. Every new candidate starts on RP-Trial at ₹0 with no expiry, unlocking sample dictations, typing lessons, and instant scorecards.',
  },
  {
    id: 'faq-hindi-layouts',
    category: 'Typing',
    question: 'Which Hindi typing keyboard layouts are supported?',
    answer: 'The Typing Studio supports Mangal (InScript), Remington Gail, and KrutiDev 010 alongside English commission-pattern skill tests.',
  },
  {
    id: 'faq-fee-utr',
    category: 'Payments',
    question: 'How long does UPI UTR fee verification take?',
    answer: 'Submit your 12-digit UPI UTR and clear screenshot. Verification is handled online during support hours (Mon–Sat, 10 AM – 7 PM IST), typically within 24 hours.',
  },
  {
    id: 'faq-book-shipping',
    category: 'Books',
    question: 'How are printed books delivered without a branch?',
    answer: 'Printed editions ship advance-only (Non-COD) via courier across India within 2–3 working days after verification, with live AWB tracking inside your account.',
  },
  {
    id: 'faq-ebook',
    category: 'Books',
    question: 'When do virtual eBooks unlock?',
    answer: 'Instant portal eBooks unlock inside your account immediately once approved. Free or 100%-coupon eBooks unlock right away.',
  },
  {
    id: 'faq-damaged',
    category: 'Refunds',
    question: 'What if my printed book arrives damaged or incorrect?',
    answer: 'Record a brief unboxing video within 48 hours of delivery and submit a ticket in Help Desk for free replacement or refund review.',
  },
  {
    id: 'faq-devices',
    category: 'Security',
    question: 'Can I use both my phone and laptop?',
    answer: 'Yes, you can log in from mobile or desktop — only 1 active session is permitted at a time to protect your account from sharing.',
  },
];

export function filterOnlineFaqs(
  faqs: ReadonlyArray<OnlineFaqItem> = DEFAULT_ONLINE_FAQS,
  rawQuery = ''
): OnlineFaqItem[] {
  const list = Array.isArray(faqs) ? [...faqs] : [];
  const tokens = String(rawQuery || '')
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return list;
  return list.filter((faq) => {
    const hay = `${faq.category} ${faq.question} ${faq.answer}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
}

export function formatSupportTicketId(rawId: unknown, _submittedDate?: unknown): string {
  const str = String(rawId || '').trim();
  if (!str) return 'RP-TKT-000';
  if (/^rp-tkt-/i.test(str)) {
    return `RP-TKT-${str.replace(/^rp-tkt-/i, '').toUpperCase()}`;
  }
  if (/^fbd-/i.test(str)) {
    return `RP-TKT-${str.replace(/^fbd-/i, '').toUpperCase()}`;
  }
  return `RP-TKT-${str.replace(/[^a-z0-9-]/gi, '').toUpperCase() || '000'}`;
}

export function normalizeTicketStatus(rawStatus: unknown, hasAdminResponse = false): 'Open' | 'In Progress' | 'Resolved' {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'resolved' || s === 'closed' || s === 'answered' || s === 'done') return 'Resolved';
  if (s === 'in progress' || s === 'pending review' || s === 'reviewing' || s === 'working') return 'In Progress';
  if (s === 'open' || s === 'pending' || s === 'new') return hasAdminResponse ? 'Resolved' : 'Open';
  return hasAdminResponse ? 'Resolved' : 'Open';
}

export interface TicketSlaInput {
  id?: unknown;
  submittedDate?: unknown;
  status?: unknown;
  adminResponse?: unknown;
  priority?: unknown;
  nowMs?: number;
}

export interface TicketSlaResult {
  ticketId: string;
  status: 'Open' | 'In Progress' | 'Resolved';
  slaHours: number;
  isOverdue: boolean;
  slaLabel: string;
  slaColor: string;
}

export function computeSupportTicketSla(input: TicketSlaInput = {}): TicketSlaResult {
  const ticketId = formatSupportTicketId(input.id, input.submittedDate);
  const respText = String(input.adminResponse || '').trim();
  const hasResp = Boolean(respText && respText !== '-');
  const status = normalizeTicketStatus(input.status, hasResp);
  const prio = String(input.priority || '').toLowerCase();
  const isUrgent = prio.includes('high') || prio.includes('urgent') || prio.includes('critical');
  const slaHours = isUrgent ? 12 : 24;

  if (status === 'Resolved') {
    return {
      ticketId,
      status,
      slaHours,
      isOverdue: false,
      slaLabel: 'Resolved',
      slaColor: '#059669',
    };
  }

  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const subMs = input.submittedDate ? Date.parse(String(input.submittedDate)) : NaN;
  const elapsedHours = Number.isFinite(subMs) ? Math.max(0, (nowMs - subMs) / 3600000) : 0;
  const isOverdue = Number.isFinite(subMs) && elapsedHours > slaHours;

  if (isOverdue) {
    const overH = Math.max(1, Math.round(elapsedHours - slaHours));
    return {
      ticketId,
      status,
      slaHours,
      isOverdue: true,
      slaLabel: `Overdue +${overH}h (${slaHours}h SLA)`,
      slaColor: '#dc2626',
    };
  }
  const remH = Number.isFinite(subMs) ? Math.max(1, Math.round(slaHours - elapsedHours)) : slaHours;
  return {
    ticketId,
    status,
    slaHours,
    isOverdue: false,
    slaLabel: `${remH}h left · SLA ${slaHours}h`,
    slaColor: status === 'In Progress' ? '#2563eb' : '#d97706',
  };
}

export function sanitizeLiveClassUrl(rawUrl: unknown): string {
  const str = String(rawUrl || '').trim();
  if (!str || str === '-') return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export interface LiveClassEntry {
  classId: string;
  title: string;
  batchName: string;
  platform: string;
  meetingUrl: string;
  recordingUrl: string;
  scheduledAt: string;
  status: 'Scheduled' | 'Live Now' | 'Completed';
  instructor: string;
}

export function normalizeLiveClassEntry(raw: Record<string, unknown> | null | undefined): LiveClassEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawMeet = sanitizeLiveClassUrl(raw.meetingUrl ?? raw.MeetingUrl ?? raw.url ?? '');
  const rawRec = sanitizeLiveClassUrl(raw.recordingUrl ?? raw.RecordingUrl ?? raw.replayUrl ?? '');
  const meetingUrl = rawMeet || rawRec;
  if (!meetingUrl) return null;

  const title = String(raw.title ?? raw.Title ?? 'Live Session').trim() || 'Live Session';
  const classId = String(raw.classId ?? raw.id ?? raw.ClassID ?? `LC-${title.slice(0, 8).replace(/\s+/g, '')}`).trim();
  const batchName = String(raw.batchName ?? raw.batch ?? raw.Batch ?? 'ALL').trim() || 'ALL';
  const platform = String(raw.platform ?? raw.Platform ?? 'Online').trim() || 'Online';
  const stRaw = String(raw.status ?? raw.Status ?? 'Scheduled').trim().toLowerCase();
  const status: 'Scheduled' | 'Live Now' | 'Completed' =
    stRaw === 'live now' || stRaw === 'live'
      ? 'Live Now'
      : stRaw === 'completed' || stRaw === 'ended' || stRaw === 'replay'
        ? 'Completed'
        : 'Scheduled';
  return {
    classId,
    title,
    batchName,
    platform,
    meetingUrl,
    recordingUrl: rawRec,
    scheduledAt: String(raw.scheduledAt ?? raw.startTime ?? raw.date ?? '').trim(),
    status,
    instructor: String(raw.instructor ?? raw.teacher ?? '').trim(),
  };
}

export function filterLiveClassesForUser(
  classes: ReadonlyArray<LiveClassEntry>,
  role: unknown,
  userBatches: ReadonlyArray<string> = []
): LiveClassEntry[] {
  const list = Array.isArray(classes) ? classes : [];
  const roleLow = String(role || 'user').toLowerCase().trim();
  if (roleLow === 'superadmin' || roleLow === 'admin' || roleLow === 'member') {
    return [...list];
  }
  const owned = new Set(
    (Array.isArray(userBatches) ? userBatches : [])
      .map((b) => String(b || '').trim().toLowerCase())
      .filter(Boolean)
  );
  return list.filter((c) => {
    const b = String(c.batchName || 'ALL').trim().toLowerCase();
    return !b || b === 'all' || b === 'public' || b === 'rp-trail' || owned.has(b);
  });
}

export interface SharingAlertEntry {
  userId: string;
  userName: string;
  email: string;
  batch: string;
  status: string;
  riskLevel: 'High' | 'Medium';
  distinctIpCount: number;
  sessionConflicts: number;
  loginCount: number;
  reasons: string[];
}

export function detectSuspiciousAccountSharing(
  logs: ReadonlyArray<Record<string, unknown>> = [],
  users: ReadonlyArray<Record<string, unknown>> = [],
  windowHours = 24,
  nowMs: number = Date.now()
): SharingAlertEntry[] {
  const cutoff = nowMs - Math.max(1, windowHours) * 3600000;
  const userMap = new Map<string, Record<string, unknown>>();
  for (const u of users || []) {
    const id = String(u.UserID ?? u.userId ?? '').trim();
    if (id) userMap.set(id.toLowerCase(), u);
  }
  const stats = new Map<string, { userId: string; ips: Set<string>; conflicts: number; logins: number }>();
  for (const row of logs || []) {
    const uid = String(row.UserID ?? row.userId ?? '').trim();
    if (!uid) continue;
    const ts = Date.parse(String(row.Timestamp ?? row.timestamp ?? ''));
    if (!Number.isFinite(ts) || ts < cutoff) continue;
    const type = String(row.ActivityType ?? row.activityType ?? '').toUpperCase();
    if (!type.includes('LOGIN') && !type.includes('SESSION_CONFLICT')) continue;
    const key = uid.toLowerCase();
    let entry = stats.get(key);
    if (!entry) {
      entry = { userId: uid, ips: new Set<string>(), conflicts: 0, logins: 0 };
      stats.set(key, entry);
    }
    const ip = String(row.IPAddress ?? row.ipAddress ?? '').trim();
    if (ip && ip !== '-') entry.ips.add(ip);
    if (type.includes('SESSION_CONFLICT')) entry.conflicts += 1;
    if (type.includes('LOGIN')) entry.logins += 1;
  }

  const out: SharingAlertEntry[] = [];
  for (const [key, st] of stats.entries()) {
    const distinctIpCount = st.ips.size;
    const isHigh = distinctIpCount >= 3 || st.conflicts >= 2;
    const isMed = distinctIpCount >= 2 && (st.conflicts >= 1 || st.logins >= 4);
    if (!isHigh && !isMed) continue;
    const u = userMap.get(key) || {};
    const reasons: string[] = [];
    if (distinctIpCount >= 2) reasons.push(`${distinctIpCount} distinct IPs in ${windowHours}h`);
    if (st.conflicts >= 1) reasons.push(`${st.conflicts} session conflict${st.conflicts > 1 ? 's' : ''}`);
    if (st.logins >= 4) reasons.push(`${st.logins} rapid logins`);
    out.push({
      userId: st.userId,
      userName: String(u.Name ?? u.name ?? st.userId),
      email: String(u.Email ?? u.email ?? ''),
      batch: String(u.Batch ?? u.batch ?? ''),
      status: String(u.Status ?? u.status ?? 'active'),
      riskLevel: isHigh ? 'High' : 'Medium',
      distinctIpCount,
      sessionConflicts: st.conflicts,
      loginCount: st.logins,
      reasons,
    });
  }
  out.sort((a, b) => (a.riskLevel === b.riskLevel ? b.distinctIpCount - a.distinctIpCount : a.riskLevel === 'High' ? -1 : 1));
  return out;
}

export interface StaffAccountabilityActor {
  userId: string;
  actorName: string;
  role: string;
  todayCount: number;
  weekCount: number;
  categories: {
    feesAndOrders: number;
    materialsAndTests: number;
    usersAndSecurity: number;
    supportAndFeedback: number;
  };
}

export function summarizeStaffAccountability(
  logs: ReadonlyArray<Record<string, unknown>> = [],
  nowMs: number = Date.now()
): { todayTotal: number; weekTotal: number; actors: StaffAccountabilityActor[] } {
  const dayStart = new Date(nowMs);
  dayStart.setHours(0, 0, 0, 0);
  const todayStartMs = dayStart.getTime();
  const weekCutoffMs = nowMs - 7 * 86400000;

  let todayTotal = 0;
  let weekTotal = 0;
  const map = new Map<string, StaffAccountabilityActor>();

  for (const row of logs || []) {
    const role = String(row.UserRole ?? row.userRole ?? '').toLowerCase().trim();
    if (role !== 'admin' && role !== 'superadmin' && role !== 'staff' && role !== 'monitor') continue;
    const ts = Date.parse(String(row.Timestamp ?? row.timestamp ?? ''));
    if (!Number.isFinite(ts) || ts < weekCutoffMs) continue;
    const uid = String(row.UserID ?? row.userId ?? 'STAFF').trim();
    const key = uid.toLowerCase();
    let actor = map.get(key);
    if (!actor) {
      actor = {
        userId: uid,
        actorName: String(row.UserName ?? row.userName ?? uid).trim() || uid,
        role: role.toUpperCase(),
        todayCount: 0,
        weekCount: 0,
        categories: {
          feesAndOrders: 0,
          materialsAndTests: 0,
          usersAndSecurity: 0,
          supportAndFeedback: 0,
        },
      };
      map.set(key, actor);
    }
    const isToday = ts >= todayStartMs;
    actor.weekCount += 1;
    weekTotal += 1;
    if (isToday) {
      actor.todayCount += 1;
      todayTotal += 1;
    }
    const type = String(row.ActivityType ?? row.activityType ?? '').toUpperCase();
    if (type.includes('FEE') || type.includes('BOOK') || type.includes('ORDER') || type.includes('REFUND') || type.includes('COURIER')) {
      actor.categories.feesAndOrders += 1;
    } else if (type.includes('FEEDBACK') || type.includes('SUPPORT') || type.includes('TICKET') || type.includes('OUTLINE') || type.includes('CHAT')) {
      actor.categories.supportAndFeedback += 1;
    } else if (type.includes('USER') || type.includes('ROLE') || type.includes('LOCK') || type.includes('PERM') || type.includes('BAN')) {
      actor.categories.usersAndSecurity += 1;
    } else {
      actor.categories.materialsAndTests += 1;
    }
  }

  const actors = Array.from(map.values()).sort((a, b) => b.weekCount - a.weekCount);
  return { todayTotal, weekTotal, actors };
}

export function buildPolicyConsentRecord(timestampIso: string = new Date().toISOString()) {
  return {
    termsAccepted: true,
    refundPolicyAccepted: true,
    acceptedAt: timestampIso,
    version: '2026.1',
  };
}

export interface PlanExpiryReminderItem {
  userId: string;
  name: string;
  role: string;
  batchOrPlan: string;
  validUntil: string;
  daysLeft: number;
  urgency: 'expired' | '1d' | '3d' | '7d';
}

export function computePlanExpiryReminders(
  users: ReadonlyArray<Record<string, unknown>> = [],
  nowMs: number = Date.now()
): PlanExpiryReminderItem[] {
  const nowDt = new Date(nowMs);
  nowDt.setHours(0, 0, 0, 0);
  const todayMid = nowDt.getTime();
  const out: PlanExpiryReminderItem[] = [];

  for (const u of users || []) {
    const role = String(u.Role ?? u.role ?? 'user').toLowerCase().trim();
    if (role === 'admin' || role === 'superadmin') continue;
    const rawDate = String(u.membershipValidUntil ?? u.enrollmentValidUntil ?? u.ValidUntil ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
    const [yy, mm, dd] = rawDate.split('-').map(Number);
    const expDt = new Date(yy, mm - 1, dd);
    expDt.setHours(0, 0, 0, 0);
    const daysLeft = Math.round((expDt.getTime() - todayMid) / 86400000);
    let urgency: 'expired' | '1d' | '3d' | '7d' | null = null;
    if (daysLeft < 0) urgency = 'expired';
    else if (daysLeft <= 1) urgency = '1d';
    else if (daysLeft <= 3) urgency = '3d';
    else if (daysLeft <= 7) urgency = '7d';
    if (!urgency) continue;
    out.push({
      userId: String(u.UserID ?? u.userId ?? '').trim(),
      name: String(u.Name ?? u.name ?? 'Student').trim(),
      role,
      batchOrPlan: String(u.membershipPlan ?? u.Batch ?? u.batch ?? '').trim(),
      validUntil: rawDate,
      daysLeft,
      urgency,
    });
  }
  out.sort((a, b) => a.daysLeft - b.daysLeft);
  return out;
}

export interface OnboardingChecklistStep {
  id: string;
  title: string;
  description: string;
  done: boolean;
  actionTarget: string;
  actionLabel: string;
}

export function computeStudentOnboardingChecklist(
  user: Record<string, unknown> | null | undefined,
  completedTestCount = 0
): {
  totalCount: number;
  completedCount: number;
  allDone: boolean;
  steps: OnboardingChecklistStep[];
} {
  const u = user || {};
  const emailDone = Boolean(u.emailVerified === true || u.EmailVerified === true || u.isEmailVerified === true);
  const rawBatch = String(u.batch ?? u.Batch ?? 'RP-Trail').trim().toLowerCase();
  const batchDone = Boolean(rawBatch && rawBatch !== 'rp-trail' && rawBatch !== 'rp-trial' && rawBatch !== '-');
  const testDone = Number(completedTestCount || 0) >= 1;

  const steps: OnboardingChecklistStep[] = [
    {
      id: 'verify-email',
      title: 'Verify Your Email',
      description: 'Required for login OTP, receipts & exam alerts.',
      done: emailDone,
      actionTarget: 'profile',
      actionLabel: 'Verify Email',
    },
    {
      id: 'join-batch',
      title: 'Pick Your Target Batch',
      description: 'Unlock structured dictations, tests & live ranks.',
      done: batchDone,
      actionTarget: 'buy-plans',
      actionLabel: 'View Plans',
    },
    {
      id: 'first-test',
      title: 'Complete Your First Drill',
      description: 'Try a dictation or typing test to see your WPM scorecard.',
      done: testDone,
      actionTarget: 'audio',
      actionLabel: 'Start Practice',
    },
  ];
  const completedCount = steps.filter((s) => s.done).length;
  return {
    totalCount: steps.length,
    completedCount,
    allDone: completedCount === steps.length,
    steps,
  };
}

/* ==========================================================================
 * Zero-Cost One-Room Office & Temporary Student-Staff Helpers
 * ========================================================================== */

export type StaffPermExpiryState = 'none' | 'active' | 'expiring_soon' | 'expired';

export interface StaffPermExpiryEvaluation {
  state: StaffPermExpiryState;
  expiryYmd: string;
  daysLeft: number | null;
  label: string;
}

export type WhatsAppTemplateKey =
  | 'fee_approved'
  | 'fee_rejected'
  | 'book_shipped'
  | 'book_packing'
  | 'ticket_reply';

export interface WhatsAppTemplateVars {
  name?: string;
  batch?: string;
  receiptNo?: string;
  reason?: string;
  bookTitle?: string;
  orderId?: string;
  courier?: string;
  tracking?: string;
  trackingUrl?: string;
}

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-\d{2}$/;

function todayIsoYmdLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function extractPermExpiryFromAdminPerms(rawPerms: unknown): string {
  const str = String(rawPerms || '').trim();
  if (!str || str === '-' || str.toUpperCase() === 'ALL' || str === '*') return '';
  for (const seg of str.split(';')) {
    const clean = seg.trim();
    if (!clean) continue;
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = clean.slice(0, eqIdx).trim().toUpperCase();
    if (key === 'PERM_EXPIRY') {
      const val = clean.slice(eqIdx + 1).trim();
      return YMD_RE.test(val) ? val : '';
    }
  }
  return '';
}

export function upsertPermExpiryInAdminPerms(rawPerms: unknown, expiryYmd: unknown): string {
  const cleanExp = String(expiryYmd || '').trim();
  const validExp = YMD_RE.test(cleanExp) ? cleanExp : '';
  const segs = String(rawPerms || '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s && !/^PERM_EXPIRY=/i.test(s));
  if (validExp) segs.push(`PERM_EXPIRY=${validExp}`);
  return segs.join(';');
}

export function evaluateStaffPermExpiry(
  expiryYmd: unknown,
  todayYmd: string = todayIsoYmdLocal()
): StaffPermExpiryEvaluation {
  const clean = String(expiryYmd || '').trim();
  if (!YMD_RE.test(clean)) {
    return { state: 'none', expiryYmd: '', daysLeft: null, label: 'No expiry set' };
  }
  const today = YMD_RE.test(todayYmd) ? todayYmd : todayIsoYmdLocal();
  const expMs = Date.parse(`${clean}T00:00:00Z`);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(expMs) || !Number.isFinite(todayMs)) {
    return { state: 'none', expiryYmd: '', daysLeft: null, label: 'No expiry set' };
  }
  const daysLeft = Math.round((expMs - todayMs) / 86400000);
  if (daysLeft < 0) {
    return { state: 'expired', expiryYmd: clean, daysLeft, label: `Expired (${clean})` };
  }
  if (daysLeft <= 7) {
    const suffix = daysLeft === 0 ? 'today' : `in ${daysLeft}d`;
    return { state: 'expiring_soon', expiryYmd: clean, daysLeft, label: `Expires ${suffix} (${clean})` };
  }
  return { state: 'active', expiryYmd: clean, daysLeft, label: `Active till ${clean}` };
}

export function maskContactPhone(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length < 4) return '••••';
  return `${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function maskContactEmail(raw: unknown): string {
  const str = String(raw || '').trim();
  const at = str.indexOf('@');
  if (at <= 0) return str ? '••••' : '';
  const local = str.slice(0, at);
  const domain = str.slice(at + 1);
  if (local.length <= 2) return `${local[0] || '•'}•••@${domain}`;
  return `${local.slice(0, 2)}•••@${domain}`;
}

export function maskStreetAddress(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str || str === '-') return '';
  const parts = str.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return `•••, ${parts.slice(-2).join(', ')}`;
  }
  return str.length <= 8 ? '••••' : `•••• ${str.slice(-6)}`;
}

export function validateIndianUtr(raw: unknown): {
  valid: boolean;
  isStandard12Digit: boolean;
  normalized: string;
  message: string;
} {
  const normalized = String(raw || '').replace(/\s+/g, '').toUpperCase();
  if (!normalized) {
    return { valid: false, isStandard12Digit: false, normalized: '', message: 'Enter your 12-digit UPI UTR / Transaction ID.' };
  }
  if (/^\d{12}$/.test(normalized)) {
    return { valid: true, isStandard12Digit: true, normalized, message: 'Valid 12-digit UPI UTR.' };
  }
  if (/^[A-Z0-9]{6,26}$/.test(normalized)) {
    return {
      valid: true,
      isStandard12Digit: false,
      normalized,
      message: 'Accepted as bank reference (UPI UTR is usually 12 digits — double-check before submitting).',
    };
  }
  return {
    valid: false,
    isStandard12Digit: false,
    normalized,
    message: 'Enter a valid 12-digit UPI UTR or bank reference (6–26 letters/digits, no spaces).',
  };
}

export function validateIndianPincode(raw: unknown): { valid: boolean; normalized: string; message: string } {
  const normalized = String(raw || '').replace(/\D/g, '').slice(0, 6);
  if (/^[1-9][0-9]{5}$/.test(normalized)) {
    return { valid: true, normalized, message: 'Valid 6-digit Indian PIN code.' };
  }
  return { valid: false, normalized, message: 'Enter a valid 6-digit Indian PIN code (cannot start with 0).' };
}

export function sanitizeHttpsProofUrl(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str || str === '-') return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function normalizeIndianWhatsAppDigits(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits[2])) return digits;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]/.test(digits[1])) return `91${digits.slice(1)}`;
  return '';
}

export function buildWhatsAppChatUrl(
  rawPhone: unknown,
  templateKey: WhatsAppTemplateKey,
  vars: WhatsAppTemplateVars = {}
): string {
  const waDigits = normalizeIndianWhatsAppDigits(rawPhone);
  if (!waDigits) return '';
  const name = String(vars.name || 'Student').trim();
  const batch = String(vars.batch || 'your batch').trim();
  const receipt = String(vars.receiptNo || '').trim();
  const reason = String(vars.reason || 'please share a clear screenshot / UTR').trim();
  const book = String(vars.bookTitle || 'your printed book').trim();
  const orderId = String(vars.orderId || '').trim();
  const courier = String(vars.courier || 'Courier Partner').trim();
  const tracking = String(vars.tracking || '').trim();
  const trackUrl = sanitizeHttpsProofUrl(vars.trackingUrl || '');

  let text = '';
  switch (templateKey) {
    case 'fee_approved':
      text = `Hello ${name}, your fee payment${receipt ? ` (Receipt: ${receipt})` : ''} for ${batch} is APPROVED on RP Skill | Ranjan Pathshala. आप अब अपना बैच एक्सेस कर सकते हैं।`;
      break;
    case 'fee_rejected':
      text = `Hello ${name}, your fee verification${receipt ? ` (${receipt})` : ''} for ${batch} needs correction: ${reason}. कृपया पोर्टल में सही UTR / स्क्रीनशॉट दोबारा भेजें।`;
      break;
    case 'book_packing':
      text = `Hello ${name}, your RP Book Store order${orderId ? ` (${orderId})` : ''} for "${book}" is APPROVED & being packed for courier dispatch. डिस्पैच के बाद आपको ट्रैकिंग ID मिलेगी।`;
      break;
    case 'book_shipped':
      text = `Hello ${name}, your book "${book}"${orderId ? ` (Order: ${orderId})` : ''} has been SHIPPED via ${courier}${tracking ? ` | Tracking ID: ${tracking}` : ''}.${trackUrl ? ` Track: ${trackUrl}` : ''} धन्यवाद — RP Skill | Ranjan Pathshala`;
      break;
    case 'ticket_reply':
    default:
      text = `Hello ${name}, we have replied to your support request on RP Skill | Ranjan Pathshala. कृपया पोर्टल के Help Desk में अपना उत्तर देखें।`;
      break;
  }

  return `https://wa.me/${waDigits}?text=${encodeURIComponent(text)}`;
}

export function shouldShowMonthlyBackupReminder(
  lastCompletedMonth: unknown,
  currentMonth: string = todayIsoYmdLocal().slice(0, 7)
): boolean {
  const cur = YM_RE.test(currentMonth) ? currentMonth : todayIsoYmdLocal().slice(0, 7);
  const last = String(lastCompletedMonth || '').trim();
  if (!YM_RE.test(last)) return true;
  return last < cur;
}

export function checkSelfActionConflict(
  actorId: unknown,
  targetId: unknown,
  actionLabel: string,
  isSuperadmin: boolean
): { blocked: boolean; message: string } {
  if (isSuperadmin) return { blocked: false, message: '' };
  const a = String(actorId || '').trim().toLowerCase();
  const t = String(targetId || '').trim().toLowerCase();
  if (a && t && a === t) {
    return {
      blocked: true,
      message: `Integrity guard: You cannot ${actionLabel} on your own account. Ask another Admin or the Owner.`,
    };
  }
  return { blocked: false, message: '' };
}
