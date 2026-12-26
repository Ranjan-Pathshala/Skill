/**
 * Periodic Student Progress Email Reports (Weekly, Monthly, Quarterly, Half-Yearly, Yearly)
 * and Quota-Safe Email Queue Prioritization.
 */

export type PeriodicReportPeriod = 'weekly' | 'monthly' | 'quarterly' | 'halfyearly' | 'yearly';

export interface PeriodicPeriodSpec {
  key: PeriodicReportPeriod;
  label: string;
  shortLabel: string;
  windowDays: number;
  subjectTag: string;
  scheduleHint: string;
}

export const PERIODIC_REPORT_SPECS: Record<PeriodicReportPeriod, PeriodicPeriodSpec> = {
  weekly: {
    key: 'weekly',
    label: 'Weekly Progress Report',
    shortLabel: 'Weekly',
    windowDays: 7,
    subjectTag: 'Weekly',
    scheduleHint: 'Every Sunday (last 7 days)',
  },
  monthly: {
    key: 'monthly',
    label: 'Monthly Progress Report',
    shortLabel: 'Monthly',
    windowDays: 30,
    subjectTag: 'Monthly',
    scheduleHint: '1st of every month (last 30 days)',
  },
  quarterly: {
    key: 'quarterly',
    label: 'Quarterly Progress Report',
    shortLabel: 'Quarterly',
    windowDays: 90,
    subjectTag: 'Quarterly (3-Month)',
    scheduleHint: 'Jan 1, Apr 1, Jul 1, Oct 1 (last 90 days)',
  },
  halfyearly: {
    key: 'halfyearly',
    label: 'Half-Yearly Progress Report',
    shortLabel: 'Half-Yearly',
    windowDays: 180,
    subjectTag: 'Half-Yearly (6-Month)',
    scheduleHint: 'Jan 1 & Jul 1 (last 180 days)',
  },
  yearly: {
    key: 'yearly',
    label: 'Yearly Progress Report',
    shortLabel: 'Yearly',
    windowDays: 365,
    subjectTag: 'Annual (12-Month)',
    scheduleHint: 'Jan 1 every year (last 365 days)',
  },
};

export const PERIODIC_REPORT_ORDER: PeriodicReportPeriod[] = [
  'weekly',
  'monthly',
  'quarterly',
  'halfyearly',
  'yearly',
];

export type EmailQueuePriority = 'otp' | 'payment' | 'shipping' | 'reminder' | 'periodic_report';

export const EMAIL_PRIORITY_RANK: Record<EmailQueuePriority, number> = {
  otp: 1,
  payment: 2,
  shipping: 3,
  reminder: 4,
  periodic_report: 5,
};

export interface StudentAttemptLike {
  userId?: string;
  UserID?: string;
  category?: string;
  Category?: string;
  wpm?: number | string;
  WPM?: number | string;
  netWpm?: number | string;
  NetWPM?: number | string;
  accuracy?: number | string;
  Accuracy?: number | string;
  mistakes?: number | string;
  Mistakes?: number | string;
  timestamp?: string | number | Date;
  Timestamp?: string | number | Date;
  TypingDate?: string;
  Date?: string;
}

export interface StudentPeriodicSummary {
  period: PeriodicReportPeriod;
  periodLabel: string;
  startIso: string;
  endIso: string;
  totalTests: number;
  activeDays: number;
  avgWpm: number;
  bestWpm: number;
  avgAccuracy: number;
  stenoTests: number;
  typingTests: number;
  cbtTests: number;
  otherTests: number;
}

export interface PeriodicEmailPlanResult {
  canSendNow: number;
  queuedForLater: number;
  reservedForCritical: number;
  dailyRemainingQuota: number;
}

export function normalizePeriodicPeriod(raw: unknown): PeriodicReportPeriod | null {
  const s = String(raw || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (s === 'weekly' || s === 'week') return 'weekly';
  if (s === 'monthly' || s === 'month') return 'monthly';
  if (s === 'quarterly' || s === 'quarter') return 'quarterly';
  if (s === 'halfyearly' || s === 'halfyear' || s === 'semiannual' || s === 'biannual') return 'halfyearly';
  if (s === 'yearly' || s === 'year' || s === 'annual') return 'yearly';
  return null;
}

export function getPeriodicWindowRange(
  period: PeriodicReportPeriod,
  referenceNow: Date = new Date(),
): { startMs: number; endMs: number; startIso: string; endIso: string; periodKey: string } {
  const spec = PERIODIC_REPORT_SPECS[period];
  const endMs = referenceNow.getTime();
  const startMs = endMs - spec.windowDays * 24 * 60 * 60 * 1000;
  const startDate = new Date(startMs);
  const endDate = new Date(endMs);
  const yyyy = endDate.getUTCFullYear();
  const mm = String(endDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(endDate.getUTCDate()).padStart(2, '0');
  return {
    startMs,
    endMs,
    startIso: startDate.toISOString(),
    endIso: endDate.toISOString(),
    periodKey: `${period}_${yyyy}-${mm}-${dd}`,
  };
}

export function getDuePeriodicPeriods(date: Date = new Date()): PeriodicReportPeriod[] {
  const due: PeriodicReportPeriod[] = [];
  const dayOfWeek = date.getUTCDay(); // 0 = Sun
  const dayOfMonth = date.getUTCDate();
  const month = date.getUTCMonth(); // 0 = Jan

  if (dayOfWeek === 0) due.push('weekly');
  if (dayOfMonth === 1) {
    due.push('monthly');
    if (month % 3 === 0) due.push('quarterly');
    if (month === 0 || month === 6) due.push('halfyearly');
    if (month === 0) due.push('yearly');
  }
  return due;
}

function parseAttemptMs(raw: StudentAttemptLike): number {
  const candidate = raw.timestamp ?? raw.Timestamp ?? raw.TypingDate ?? raw.Date ?? '';
  if (candidate instanceof Date) return candidate.getTime();
  if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate;
  const s = String(candidate || '').trim();
  if (!s) return NaN;

  // Handle DD/MM/YYYY [HH:MM[:SS]]
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dmy) {
    const day = Number(dmy[1]);
    const mon = Number(dmy[2]) - 1;
    const yr = Number(dmy[3]);
    const hr = Number(dmy[4] || 0);
    const min = Number(dmy[5] || 0);
    const sec = Number(dmy[6] || 0);
    return new Date(yr, mon, day, hr, min, sec).getTime();
  }

  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function toNum(v: unknown): number {
  const n = Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

export function aggregateStudentPeriodicSummary(
  attempts: StudentAttemptLike[],
  period: PeriodicReportPeriod,
  referenceNow: Date = new Date(),
): StudentPeriodicSummary {
  const spec = PERIODIC_REPORT_SPECS[period];
  const { startMs, endMs, startIso, endIso } = getPeriodicWindowRange(period, referenceNow);

  let totalTests = 0;
  let wpmSum = 0;
  let wpmCount = 0;
  let bestWpm = 0;
  let accSum = 0;
  let accCount = 0;
  let stenoTests = 0;
  let typingTests = 0;
  let cbtTests = 0;
  let otherTests = 0;
  const activeDaySet = new Set<string>();

  for (const row of attempts || []) {
    const ms = parseAttemptMs(row);
    if (!Number.isFinite(ms) || ms < startMs || ms > endMs) continue;

    totalTests += 1;
    const dayKey = new Date(ms).toISOString().slice(0, 10);
    activeDaySet.add(dayKey);

    const cat = String(row.category ?? row.Category ?? '').toLowerCase();
    if (cat.includes('steno') || cat.includes('dictation') || cat.includes('pitman')) {
      stenoTests += 1;
    } else if (cat.includes('cbt') || cat.includes('mcq') || cat.includes('pre')) {
      cbtTests += 1;
    } else if (cat.includes('typ')) {
      typingTests += 1;
    } else {
      otherTests += 1;
    }

    const wpm = toNum(row.netWpm ?? row.NetWPM ?? row.wpm ?? row.WPM);
    if (wpm > 0) {
      wpmSum += wpm;
      wpmCount += 1;
      if (wpm > bestWpm) bestWpm = wpm;
    }

    const acc = toNum(row.accuracy ?? row.Accuracy);
    if (acc > 0) {
      accSum += Math.min(100, acc);
      accCount += 1;
    }
  }

  return {
    period,
    periodLabel: spec.label,
    startIso,
    endIso,
    totalTests,
    activeDays: activeDaySet.size,
    avgWpm: wpmCount > 0 ? Math.round((wpmSum / wpmCount) * 10) / 10 : 0,
    bestWpm: Math.round(bestWpm * 10) / 10,
    avgAccuracy: accCount > 0 ? Math.round((accSum / accCount) * 10) / 10 : 0,
    stenoTests,
    typingTests,
    cbtTests,
    otherTests,
  };
}

export function evaluatePeriodicEmailPlan(
  recipientCount: number,
  dailyRemainingQuota: number,
  criticalReserve: number = 25,
): PeriodicEmailPlanResult {
  const total = Math.max(0, Math.floor(Number(recipientCount) || 0));
  const remaining = Math.max(0, Math.floor(Number(dailyRemainingQuota) || 0));
  const reserve = Math.max(0, Math.floor(Number(criticalReserve) || 0));
  const usable = Math.max(0, remaining - reserve);
  const canSendNow = Math.min(total, usable);
  return {
    canSendNow,
    queuedForLater: Math.max(0, total - canSendNow),
    reservedForCritical: Math.min(remaining, reserve),
    dailyRemainingQuota: remaining,
  };
}

export function compareEmailQueuePriority(
  a: { priority?: string; createdAt?: string },
  b: { priority?: string; createdAt?: string },
): number {
  const ra = EMAIL_PRIORITY_RANK[String(a.priority || 'periodic_report').toLowerCase() as EmailQueuePriority] ?? 9;
  const rb = EMAIL_PRIORITY_RANK[String(b.priority || 'periodic_report').toLowerCase() as EmailQueuePriority] ?? 9;
  if (ra !== rb) return ra - rb;
  return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
}

function escapeEmailHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildPeriodicStudentReportEmail(
  studentName: string,
  summary: StudentPeriodicSummary,
  portalUrl: string = 'https://ranjanpathshala.github.io',
): { subject: string; htmlBody: string } {
  const spec = PERIODIC_REPORT_SPECS[summary.period];
  const safeName = escapeEmailHtml(studentName || 'Student');
  const startLabel = summary.startIso.slice(0, 10);
  const endLabel = summary.endIso.slice(0, 10);
  const subject = `Your ${spec.subjectTag} Progress Report — ${summary.totalTests} Tests | Avg ${summary.avgWpm} WPM`;

  const htmlBody = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;color:#0f172a;">
      <div style="background:#0f172a;color:#fff;padding:18px 22px;">
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">RP Skill &amp; Ranjan Pathshala</div>
        <h2 style="margin:4px 0 0;font-size:20px;">${escapeEmailHtml(spec.label)}</h2>
        <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">Period: ${escapeEmailHtml(startLabel)} to ${escapeEmailHtml(endLabel)}</div>
      </div>
      <div style="padding:20px 22px;">
        <p style="margin:0 0 14px;font-size:14px;">Hi <strong>${safeName}</strong>, here is your ${escapeEmailHtml(spec.shortLabel.toLowerCase())} preparation summary:</p>
        <table style="width:100%;border-collapse:collapse;margin-bottom:16px;font-size:13px;">
          <tr>
            <td style="padding:10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Total Tests</strong><div style="font-size:20px;color:#0284c7;font-weight:800;">${summary.totalTests}</div></td>
            <td style="padding:10px;border:1px solid #e2e8f0;background:#f8fafc;"><strong>Active Days</strong><div style="font-size:20px;color:#059669;font-weight:800;">${summary.activeDays}</div></td>
          </tr>
          <tr>
            <td style="padding:10px;border:1px solid #e2e8f0;"><strong>Avg / Best WPM</strong><div style="font-size:18px;font-weight:800;">${summary.avgWpm} / ${summary.bestWpm}</div></td>
            <td style="padding:10px;border:1px solid #e2e8f0;"><strong>Avg Accuracy</strong><div style="font-size:18px;color:#4f46e5;font-weight:800;">${summary.avgAccuracy}%</div></td>
          </tr>
        </table>
        <div style="font-size:13px;background:#f1f5f9;padding:12px 14px;border-radius:8px;margin-bottom:16px;">
          <strong>Category Breakdown:</strong>
          Stenography: <strong>${summary.stenoTests}</strong> &middot;
          Typing: <strong>${summary.typingTests}</strong> &middot;
          CBT: <strong>${summary.cbtTests}</strong>${summary.otherTests ? ` &middot; Other: <strong>${summary.otherTests}</strong>` : ''}
        </div>
        <a href="${escapeEmailHtml(portalUrl)}" style="display:inline-block;background:#0284c7;color:#fff;text-decoration:none;font-weight:700;font-size:13px;padding:10px 18px;border-radius:8px;">Open Practice Portal &amp; Continue Streak</a>
        <p style="margin:16px 0 0;font-size:11px;color:#64748b;">You are receiving this because you are registered at RP Skill &amp; Ranjan Pathshala. If you don't see future emails in Inbox, check your Gmail Spam/Promotions folder.</p>
      </div>
    </div>
  `.trim();

  return { subject, htmlBody };
}
