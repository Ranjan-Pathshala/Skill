export interface SupportTicketSlaInfo {
  ticketId: string;
  status: 'Open' | 'In Progress' | 'Resolved';
  slaLabel: string;
  slaColor: string;
  isOverdue: boolean;
  elapsedHours: number;
}

export interface CannedSupportReply {
  id: string;
  label: string;
  recommendedStatus: 'In Progress' | 'Resolved';
  text: string;
}

export const CANNED_SUPPORT_REPLIES: ReadonlyArray<CannedSupportReply> = [
  {
    id: 'access-activated',
    label: 'Access Activated',
    recommendedStatus: 'Resolved',
    text: 'Your batch/module access has been activated after verification. Please refresh your portal or re-open the Dashboard to access all assigned materials.'
  },
  {
    id: 'payment-review',
    label: 'Payment Under Review',
    recommendedStatus: 'In Progress',
    text: 'We have received your payment/UTR details and forwarded them to our accounts verification team. Access will be updated shortly once confirmed.'
  },
  {
    id: 'media-cache',
    label: 'Clear Audio/PDF Cache',
    recommendedStatus: 'In Progress',
    text: 'Please try reloading the Audio/PDF once on a stable connection, or open in Chrome/Edge with browser cache cleared for this tab. Reply back with your device & browser if it still persists.'
  },
  {
    id: 'shorthand-reviewed',
    label: 'Shorthand Pad Feedback',
    recommendedStatus: 'Resolved',
    text: 'Your uploaded shorthand pad page has been reviewed by our mentor team. Please check the Shorthand Pad tab to view stroke annotations and feedback.'
  },
  {
    id: 'book-dispatch',
    label: 'Book Shipping Update',
    recommendedStatus: 'In Progress',
    text: 'Your physical book order is being packed/dispatched. Tracking ID and courier details will appear in My Book Orders once handed over to our shipping partner.'
  }
];

export function formatSupportTicketId(rawId: unknown, submittedDate?: unknown): string {
  const s = String(rawId || '').trim();
  if (/^RP-TKT-/i.test(s)) return s.toUpperCase();
  if (s) {
    const clean = s.replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
    return clean.startsWith('FBD-') ? `RP-TKT-${clean.slice(4)}` : `RP-TKT-${clean}`;
  }
  const ts = submittedDate ? Date.parse(String(submittedDate)) : NaN;
  const stamp = Number.isFinite(ts) ? String(ts).slice(-6) : String(Date.now()).slice(-6);
  return `RP-TKT-${stamp}`;
}

export function normalizeTicketStatus(rawStatus: unknown, hasAdminReply = false): 'Open' | 'In Progress' | 'Resolved' {
  const s = String(rawStatus || '').toLowerCase().trim().replace(/[_-]+/g, ' ');
  if (s === 'resolved' || s === 'closed' || s === 'replied') return 'Resolved';
  if (s === 'in progress' || s === 'inprogress' || s === 'pending review' || s === 'processing') return 'In Progress';
  if (s === 'open' || s === 'pending' || s === 'new') return 'Open';
  return hasAdminReply ? 'Resolved' : 'Open';
}

export function computeSupportTicketSla(input: {
  id?: unknown;
  submittedDate?: unknown;
  status?: unknown;
  adminResponse?: unknown;
  priority?: unknown;
  nowMs?: number;
}): SupportTicketSlaInfo {
  const replyText = String(input?.adminResponse || '').trim();
  const hasReply = Boolean(replyText && replyText !== '-');
  const status = normalizeTicketStatus(input?.status, hasReply);
  const ticketId = formatSupportTicketId(input?.id, input?.submittedDate);
  const parsedMs = input?.submittedDate ? Date.parse(String(input.submittedDate)) : NaN;
  const nowMs = typeof input?.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const elapsedHours = Number.isFinite(parsedMs) ? Math.max(0, Math.round((nowMs - parsedMs) / 3600000)) : 0;
  const prio = String(input?.priority || '').toLowerCase();
  const slaThresholdHours = prio.includes('high') || prio.includes('urgent') ? 12 : 24;

  if (status === 'Resolved') {
    return {
      ticketId,
      status,
      slaLabel: 'Resolved',
      slaColor: '#059669',
      isOverdue: false,
      elapsedHours
    };
  }
  const isOverdue = elapsedHours > slaThresholdHours;
  return {
    ticketId,
    status,
    slaLabel: isOverdue ? `Overdue (${elapsedHours}h > ${slaThresholdHours}h SLA)` : `SLA ${slaThresholdHours}h (${elapsedHours}h elapsed)`,
    slaColor: isOverdue ? '#dc2626' : (status === 'In Progress' ? '#2563eb' : '#d97706'),
    isOverdue,
    elapsedHours
  };
}

export function sanitizeLiveClassUrl(rawUrl: unknown): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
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
  instructorName: string;
  platform: string;
  meetingUrl: string;
  recordingUrl?: string;
  recordingNotes?: string;
  scheduledDate: string;
  startTime: string;
  durationMins: number;
  status: 'Scheduled' | 'Live Now' | 'Completed';
  updatedAt: string;
}

export function normalizeLiveClassEntry(raw: Record<string, unknown>): LiveClassEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || raw.Title || '').trim();
  const meetingUrl = sanitizeLiveClassUrl(raw.meetingUrl || raw.MeetingUrl || raw.url || '');
  const recordingUrl = sanitizeLiveClassUrl(raw.recordingUrl || raw.RecordingUrl || raw.replayUrl || '');
  if (!title || (!meetingUrl && !recordingUrl)) return null;
  const rawStatus = String(raw.status || raw.Status || 'Scheduled').trim();
  const status: 'Scheduled' | 'Live Now' | 'Completed' =
    /live/i.test(rawStatus) ? 'Live Now' : (/comp/i.test(rawStatus) ? 'Completed' : 'Scheduled');
  return {
    classId: String(raw.classId || raw.ClassID || `LC-${Date.now()}`).trim(),
    title,
    batchName: String(raw.batchName || raw.BatchName || raw.batch || 'ALL').trim() || 'ALL',
    instructorName: String(raw.instructorName || raw.InstructorName || 'RP Faculty').trim() || 'RP Faculty',
    platform: String(raw.platform || raw.Platform || 'Zoom').trim() || 'Zoom',
    meetingUrl: meetingUrl || recordingUrl,
    recordingUrl,
    recordingNotes: String(raw.recordingNotes || raw.RecordingNotes || '').trim().slice(0, 240),
    scheduledDate: String(raw.scheduledDate || raw.ScheduledDate || '').trim(),
    startTime: String(raw.startTime || raw.StartTime || '').trim(),
    durationMins: Math.max(10, Math.min(360, Number(raw.durationMins || raw.DurationMins || 60) || 60)),
    status,
    updatedAt: String(raw.updatedAt || raw.UpdatedAt || new Date().toISOString())
  };
}

export function filterLiveClassesForUser(
  classes: ReadonlyArray<LiveClassEntry>,
  userRole: unknown,
  userBatches: ReadonlyArray<string> | string
): LiveClassEntry[] {
  const roleLow = String(userRole || 'user').toLowerCase().trim();
  const isPrivileged = roleLow === 'admin' || roleLow === 'superadmin' || roleLow === 'member';
  const batchSet = new Set(
    (Array.isArray(userBatches) ? userBatches : String(userBatches || '').split(','))
      .map(b => b.trim().toLowerCase())
      .filter(Boolean)
  );
  return (Array.isArray(classes) ? classes : []).filter((cls) => {
    if (!cls || !sanitizeLiveClassUrl(cls.meetingUrl)) return false;
    if (isPrivileged) return true;
    const bStr = String(cls.batchName || 'ALL').trim();
    if (!bStr || bStr.toUpperCase() === 'ALL') return true;
    const clsBatches = bStr.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    return clsBatches.some(b => batchSet.has(b));
  });
}

export interface SuspiciousSharingAlert {
  userId: string;
  userName: string;
  email: string;
  batch: string;
  status: string;
  distinctIpCount: number;
  sessionConflicts: number;
  loginEvents: number;
  riskLevel: 'High' | 'Medium';
  reasons: string[];
  latestTimestamp: string;
}

export function detectSuspiciousAccountSharing(
  logs: ReadonlyArray<Record<string, unknown>>,
  users: ReadonlyArray<Record<string, unknown>> = [],
  windowHours = 24,
  nowMs = Date.now()
): SuspiciousSharingAlert[] {
  const cutoffMs = nowMs - Math.max(1, windowHours) * 3600000;
  const userLookup = new Map<string, Record<string, unknown>>();
  for (const u of (Array.isArray(users) ? users : [])) {
    const uid = String(u.UserID || u.userId || '').trim();
    if (uid) userLookup.set(uid, u);
  }

  interface Agg {
    userId: string;
    userName: string;
    ips: Set<string>;
    sessionConflicts: number;
    loginEvents: number;
    latestMs: number;
    latestTimestamp: string;
  }
  const byUser = new Map<string, Agg>();

  for (const log of (Array.isArray(logs) ? logs : [])) {
    const uid = String(log.UserID || log.userId || '').trim();
    if (!uid || uid === '-' || uid.toUpperCase() === 'GUEST' || uid.toUpperCase() === 'SYSTEM') continue;
    const tsRaw = String(log.Timestamp || log.timestamp || '').trim();
    const tsMs = tsRaw ? Date.parse(tsRaw) : NaN;
    if (Number.isFinite(tsMs) && tsMs < cutoffMs) continue;

    const actType = String(log.ActivityType || log.activityType || '').toUpperCase().trim();
    const details = String(log.Details || log.details || '');
    const ip = String(log.IPAddress || log.ipAddress || '').trim();
    const isAuthSignal =
      actType.includes('LOGIN') ||
      actType.includes('SESSION') ||
      actType.includes('MFA') ||
      /session_conflict|displaced|another device|another browser/i.test(details);

    if (!isAuthSignal && !ip) continue;

    let agg = byUser.get(uid);
    if (!agg) {
      agg = {
        userId: uid,
        userName: String(log.UserName || log.userName || uid).trim(),
        ips: new Set<string>(),
        sessionConflicts: 0,
        loginEvents: 0,
        latestMs: 0,
        latestTimestamp: tsRaw
      };
      byUser.set(uid, agg);
    }
    if (ip && ip !== '-' && ip.toLowerCase() !== 'unknown') {
      agg.ips.add(ip);
    }
    if (actType.includes('SESSION_CONFLICT') || /displaced|another device|another browser|only 1 active session/i.test(details)) {
      agg.sessionConflicts += 1;
    }
    if (actType === 'USER_LOGIN' || actType === 'LOGIN') {
      agg.loginEvents += 1;
    }
    if (Number.isFinite(tsMs) && tsMs >= agg.latestMs) {
      agg.latestMs = tsMs;
      agg.latestTimestamp = tsRaw;
    }
  }

  const alerts: SuspiciousSharingAlert[] = [];
  for (const agg of byUser.values()) {
    const distinctIpCount = agg.ips.size;
    const reasons: string[] = [];
    if (distinctIpCount >= 3) reasons.push(`${distinctIpCount} distinct IPs in ${windowHours}h`);
    if (agg.sessionConflicts >= 2) reasons.push(`${agg.sessionConflicts} session displacements`);
    if (agg.loginEvents >= 4) reasons.push(`${agg.loginEvents} rapid logins`);
    if (reasons.length === 0) continue;

    const uRec = userLookup.get(agg.userId);
    const riskLevel: 'High' | 'Medium' =
      (distinctIpCount >= 4 || agg.sessionConflicts >= 3 || reasons.length >= 2) ? 'High' : 'Medium';

    alerts.push({
      userId: agg.userId,
      userName: String(uRec?.Name || uRec?.name || agg.userName || agg.userId),
      email: String(uRec?.Email || uRec?.email || ''),
      batch: String(uRec?.Batch || uRec?.batch || ''),
      status: String(uRec?.Status || uRec?.status || 'active'),
      distinctIpCount,
      sessionConflicts: agg.sessionConflicts,
      loginEvents: agg.loginEvents,
      riskLevel,
      reasons,
      latestTimestamp: agg.latestTimestamp
    });
  }

  return alerts.sort((a, b) => {
    if (a.riskLevel !== b.riskLevel) return a.riskLevel === 'High' ? -1 : 1;
    return (b.sessionConflicts + b.distinctIpCount) - (a.sessionConflicts + a.distinctIpCount);
  });
}

export interface StaffAccountabilityRow {
  actorKey: string;
  actorName: string;
  role: string;
  todayCount: number;
  weekCount: number;
  categories: {
    feesAndOrders: number;
    materialsAndTests: number;
    usersAndSecurity: number;
    supportAndFeedback: number;
    other: number;
  };
  lastActiveAt: string;
}

export function summarizeStaffAccountability(
  logs: ReadonlyArray<Record<string, unknown>>,
  nowMs = Date.now()
): { todayTotal: number; weekTotal: number; actors: StaffAccountabilityRow[] } {
  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();
  const weekStartMs = nowMs - 7 * 24 * 3600000;

  const staffMap = new Map<string, StaffAccountabilityRow & { _lastMs: number }>();
  let todayTotal = 0;
  let weekTotal = 0;

  for (const log of (Array.isArray(logs) ? logs : [])) {
    const roleRaw = String(log.UserRole || log.userRole || '').toLowerCase().trim();
    const uid = String(log.UserID || log.userId || '').trim();
    const name = String(log.UserName || log.userName || uid || 'Staff').trim();
    const actType = String(log.ActivityType || log.activityType || '').toUpperCase().trim();

    const isStaffRole = roleRaw === 'admin' || roleRaw === 'superadmin' || roleRaw === 'monitor' || roleRaw === 'batch_monitor';
    const isAdminActionType =
      actType.startsWith('ADMIN_') ||
      actType.startsWith('FEE_') ||
      actType.startsWith('BOOK_ORDER') ||
      actType.includes('PERMISSION_CHANGE') ||
      actType.includes('CROSS_DEVICE') ||
      actType.includes('LIVE_CLASS') ||
      actType === 'FEEDBACK_REPLY';

    if (!isStaffRole && !isAdminActionType) continue;

    const tsRaw = String(log.Timestamp || log.timestamp || '').trim();
    const tsMs = tsRaw ? Date.parse(tsRaw) : NaN;
    if (Number.isFinite(tsMs) && tsMs < weekStartMs) continue;

    const actorKey = `${uid || name}::${roleRaw || 'staff'}`;
    let row = staffMap.get(actorKey);
    if (!row) {
      row = {
        actorKey,
        actorName: name,
        role: (roleRaw || 'admin').toUpperCase(),
        todayCount: 0,
        weekCount: 0,
        categories: {
          feesAndOrders: 0,
          materialsAndTests: 0,
          usersAndSecurity: 0,
          supportAndFeedback: 0,
          other: 0
        },
        lastActiveAt: tsRaw,
        _lastMs: 0
      };
      staffMap.set(actorKey, row);
    }

    row.weekCount += 1;
    weekTotal += 1;
    if (!Number.isFinite(tsMs) || tsMs >= todayStartMs) {
      row.todayCount += 1;
      todayTotal += 1;
    }

    if (actType.includes('FEE') || actType.includes('BOOK') || actType.includes('PAYMENT')) {
      row.categories.feesAndOrders += 1;
    } else if (actType.includes('MATERIAL') || actType.includes('TEST') || actType.includes('CLASS')) {
      row.categories.materialsAndTests += 1;
    } else if (actType.includes('USER') || actType.includes('LOCK') || actType.includes('BATCH') || actType.includes('PERMISSION')) {
      row.categories.usersAndSecurity += 1;
    } else if (actType.includes('FEEDBACK') || actType.includes('OUTLINE') || actType.includes('SHORTHAND')) {
      row.categories.supportAndFeedback += 1;
    } else {
      row.categories.other += 1;
    }

    if (Number.isFinite(tsMs) && tsMs >= row._lastMs) {
      row._lastMs = tsMs;
      row.lastActiveAt = tsRaw;
    }
  }

  const actors = Array.from(staffMap.values())
    .sort((a, b) => (b.todayCount - a.todayCount) || (b.weekCount - a.weekCount))
    .map(({ _lastMs, ...rest }) => rest);

  return { todayTotal, weekTotal, actors };
}

export function buildPolicyConsentRecord(nowIso = new Date().toISOString()): {
  termsAccepted: true;
  refundPolicyAccepted: true;
  policyAcceptedAt: string;
} {
  return {
    termsAccepted: true,
    refundPolicyAccepted: true,
    policyAcceptedAt: nowIso
  };
}

export interface OnlineFaqItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  keywords: string[];
}

export const DEFAULT_ONLINE_FAQS: ReadonlyArray<OnlineFaqItem> = [
  {
    id: 'faq-hindi-font',
    category: 'Typing & Fonts',
    question: 'Which keyboard layout is supported for Hindi typing tests?',
    answer: 'RP Skill supports Mangal (Inscript & Remington Gail) and Kruti Dev 010 layouts inside the Typing Test workspace. Switch your OS keyboard layout or select the target font preset before starting the timer.',
    keywords: ['hindi', 'font', 'mangal', 'kruti', 'krutidev', 'remington', 'inscript', 'keyboard']
  },
  {
    id: 'faq-audio-speed',
    category: 'Dictations & Audio',
    question: 'How do I adjust dictation audio speed or rewind 10 seconds?',
    answer: 'Open any dictation inside Audio Dictations and use the playback speed selector (0.75x to 1.5x) or the rewind/forward buttons below the player. If audio buffers on mobile data, wait a few seconds or reload the track.',
    keywords: ['audio', 'dictation', 'speed', 'rewind', 'buffer', 'wpm', 'slow', 'fast']
  },
  {
    id: 'faq-manual-upi',
    category: 'Payments & Fees',
    question: 'How long does manual UPI / UTR verification take?',
    answer: 'Manual UPI / QR payments submitted with a valid 12-digit UTR number are reviewed by our accounts team during working hours. You can track status in Profile → Fee Payment History and use "Report Issue" on any receipt if there is a duplicate deduction or delay.',
    keywords: ['upi', 'utr', 'manual', 'payment', 'fee', 'verify', 'verification', 'receipt', 'duplicate']
  },
  {
    id: 'faq-book-shipping',
    category: 'Physical Books',
    question: 'How do I track my physical book order and courier status?',
    answer: 'Go to Books → My Orders to view packing status, courier partner, and tracking number once dispatched. Ensure your complete address, landmark, city, and 6-digit PIN code are correct when placing an order.',
    keywords: ['book', 'shipping', 'courier', 'tracking', 'dispatch', 'delivery', 'pincode', 'address']
  },
  {
    id: 'faq-single-session',
    category: 'Account & Security',
    question: 'Why was I logged out when signing in on another device?',
    answer: 'For account security and anti-sharing protection, only 1 active login session is allowed at a time. Signing in from a new browser or phone automatically ends the previous session. Never share your password with others.',
    keywords: ['logout', 'session', 'device', 'active', 'logged out', 'sharing', 'login']
  },
  {
    id: 'faq-class-replays',
    category: 'Live Classes',
    question: 'Where can I watch recordings of missed online doubt sessions?',
    answer: 'Open Dashboard → Live Online Doubt & Class Sessions and toggle to "Past Recordings". Replays added by faculty stay available for your assigned batch.',
    keywords: ['live', 'class', 'recording', 'replay', 'zoom', 'meet', 'missed', 'doubt']
  }
];

export function filterOnlineFaqs(
  faqs: ReadonlyArray<OnlineFaqItem>,
  query: unknown
): OnlineFaqItem[] {
  const list = Array.isArray(faqs) ? faqs : [];
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [...list];
  const tokens = q.split(/\s+/).filter(Boolean);
  return list.filter((item) => {
    const haystack = [
      item.category,
      item.question,
      item.answer,
      ...(Array.isArray(item.keywords) ? item.keywords : [])
    ].join(' ').toLowerCase();
    return tokens.every(tok => haystack.includes(tok));
  });
}

export interface PlanExpiryReminderItem {
  userId: string;
  userName: string;
  email: string;
  batchOrPlan: string;
  validUntil: string;
  daysLeft: number;
  urgency: 'expired' | '1d' | '3d' | '7d' | 'ok';
  label: string;
}

export function computePlanExpiryReminders(
  input: Record<string, unknown> | ReadonlyArray<Record<string, unknown>>,
  nowMs = Date.now()
): PlanExpiryReminderItem[] {
  const records = Array.isArray(input) ? input : (input ? [input] : []);
  const nowDate = new Date(nowMs);
  const todayMidnight = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const results: PlanExpiryReminderItem[] = [];

  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const roleLow = String(raw.role || raw.Role || 'user').toLowerCase().trim();
    if (roleLow === 'admin' || roleLow === 'superadmin') continue;
    const userId = String(raw.userId || raw.UserID || '').trim();
    const userName = String(raw.name || raw.Name || userId || 'Student').trim();
    const email = String(raw.email || raw.Email || '').trim();
    const prefs = (raw.preferences && typeof raw.preferences === 'object') ? (raw.preferences as Record<string, unknown>) : {};

    const candidates: Array<{ validUntil: string; batchOrPlan: string }> = [];
    const memValid = String(raw.membershipValidUntil || prefs.membershipValidUntil || '').trim();
    if (memValid && memValid !== '-' && !/lifetime|pending/i.test(memValid)) {
      candidates.push({
        validUntil: memValid.slice(0, 10),
        batchOrPlan: String(raw.membershipPlan || prefs.membershipPlan || 'Member All-Access Pass').trim()
      });
    }
    const batchValid = String(raw.enrollmentValidUntil || raw.BatchValidUntil || prefs.enrollmentValidUntil || '').trim();
    if (batchValid && batchValid !== '-' && !/lifetime|pending/i.test(batchValid)) {
      candidates.push({
        validUntil: batchValid.slice(0, 10),
        batchOrPlan: String(raw.batch || raw.Batch || 'Assigned Batch').trim()
      });
    }

    for (const c of candidates) {
      const m = c.validUntil.match(/^(\d{4})-(\d{2})-(\d{2})/);
      const expMs = m
        ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0).getTime()
        : Date.parse(c.validUntil);
      if (!Number.isFinite(expMs)) continue;
      const expDate = new Date(expMs);
      const expMidnight = new Date(expDate.getFullYear(), expDate.getMonth(), expDate.getDate()).getTime();
      const daysLeft = Math.round((expMidnight - todayMidnight) / 86400000);
      if (daysLeft > 7) continue;
      const urgency: PlanExpiryReminderItem['urgency'] =
        daysLeft < 0 ? 'expired' : (daysLeft <= 1 ? '1d' : (daysLeft <= 3 ? '3d' : '7d'));
      const label =
        daysLeft < 0 ? `Expired ${Math.abs(daysLeft)}d ago` :
        (daysLeft === 0 ? 'Expires today' : `Expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`);
      results.push({
        userId,
        userName,
        email,
        batchOrPlan: c.batchOrPlan,
        validUntil: c.validUntil,
        daysLeft,
        urgency,
        label
      });
    }
  }
  return results.sort((a, b) => a.daysLeft - b.daysLeft);
}

export interface OnboardingChecklistStep {
  id: 'verify-contact' | 'trial-test' | 'parent-batch';
  title: string;
  description: string;
  done: boolean;
  actionLabel: string;
  actionTarget: string;
}

export function computeStudentOnboardingChecklist(
  user: Record<string, unknown> | null | undefined,
  attemptedTestCount = 0
): { steps: OnboardingChecklistStep[]; completedCount: number; totalCount: number; allDone: boolean } {
  const u = (user && typeof user === 'object') ? user : {};
  const prefs = (u.preferences && typeof u.preferences === 'object') ? (u.preferences as Record<string, unknown>) : {};
  const emailOk = Boolean(u.emailVerified === true || prefs.emailVerified === true);
  const mobileOk = Boolean(u.mobileVerified === true || prefs.mobileVerified === true);
  const contactDone = emailOk || mobileOk;

  const testsDone = Number(attemptedTestCount) >= 1;

  const parentName = String(u.parentName || u.ParentName || prefs.parentName || prefs.guardianName || '').trim();
  const parentPhone = String(u.parentMobile || u.ParentMobile || u.parentPhone || prefs.parentMobile || prefs.guardianPhone || '').replace(/\D/g, '');
  const hasBatch = Boolean(String(u.batch || u.Batch || '').trim());
  const parentAndBatchDone = Boolean((parentName || parentPhone.length >= 10) && hasBatch);

  const steps: OnboardingChecklistStep[] = [
    {
      id: 'verify-contact',
      title: 'Verify Email / Phone',
      description: contactDone ? 'Your registered contact is verified.' : 'Confirm your email or mobile OTP in Profile to unlock alerts.',
      done: contactDone,
      actionLabel: 'Open Profile',
      actionTarget: 'profile'
    },
    {
      id: 'trial-test',
      title: 'Take 1 Trial Test',
      description: testsDone ? 'Great start! You completed your first practice test.' : 'Try one Audio Dictation or Typing test to set your baseline WPM.',
      done: testsDone,
      actionLabel: 'Start Test',
      actionTarget: 'audio'
    },
    {
      id: 'parent-batch',
      title: 'Save Parent Contact & Check Your Batch',
      description: parentAndBatchDone ? 'Guardian contact and batch details are saved.' : 'Add parent/guardian details and review your active batch in Profile.',
      done: parentAndBatchDone,
      actionLabel: 'Update Details',
      actionTarget: 'profile'
    }
  ];

  const completedCount = steps.filter(s => s.done).length;
  return {
    steps,
    completedCount,
    totalCount: steps.length,
    allDone: completedCount === steps.length
  };
}

