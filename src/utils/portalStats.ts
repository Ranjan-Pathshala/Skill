export interface FooterStatsSnapshot {
  activeUsers: number;
  totalUsers: number;
  totalVisits: number;
}

export interface FooterStatsResolveInput {
  serverStats?: Partial<FooterStatsSnapshot> & Record<string, unknown> | Record<string, unknown> | null;
  topLevelState?: Partial<FooterStatsSnapshot> | Record<string, unknown> | null;
  cachedStats?: Partial<FooterStatsSnapshot> | Record<string, unknown> | null;
  loadedUsersCount?: number;
  recentlyActiveFromList?: number;
  hasAuthoritativeServerStats?: boolean;
}

export function parseNonNegativeStat(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.floor(num);
}

/**
 * Reconciles footer counters (Active Users, Total Users, Total Visits) cleanly.
 * Once authoritative server stats arrive (from getPublicStats or getDashboardData),
 * exact server values — including 0 after deleting activity logs — always win over
 * stale localStorage cache or previous DOM text.
 */
export function resolveAuthoritativeFooterStats(input: FooterStatsResolveInput): FooterStatsSnapshot {
  const srv = input.serverStats && typeof input.serverStats === 'object' ? input.serverStats : null;
  const top = input.topLevelState && typeof input.topLevelState === 'object' ? input.topLevelState : null;
  const cached = input.cachedStats && typeof input.cachedStats === 'object' ? input.cachedStats : null;

  const srvVisits = parseNonNegativeStat(srv?.totalVisits ?? srv?.total_visits);
  const srvUsers = parseNonNegativeStat(srv?.totalUsers ?? srv?.total_users);
  const srvActive = parseNonNegativeStat(srv?.activeUsers ?? srv?.active_users);

  const hasAuth = Boolean(input.hasAuthoritativeServerStats || srvVisits !== null || srvUsers !== null);

  const topVisits = parseNonNegativeStat(top?.totalVisits);
  const cachedVisits = parseNonNegativeStat(cached?.totalVisits);
  const totalVisits = srvVisits !== null
    ? srvVisits
    : (hasAuth ? (topVisits ?? 0) : (topVisits ?? cachedVisits ?? 0));

  const topUsers = parseNonNegativeStat(top?.totalUsers);
  const cachedUsers = parseNonNegativeStat(cached?.totalUsers);
  const listUsers = typeof input.loadedUsersCount === 'number' && input.loadedUsersCount > 0
    ? Math.floor(input.loadedUsersCount)
    : 0;
  const totalUsers = srvUsers !== null
    ? srvUsers
    : (listUsers > 0 ? listUsers : (hasAuth ? (topUsers ?? 0) : (topUsers ?? cachedUsers ?? 0)));

  const topActive = parseNonNegativeStat(top?.activeUsers);
  const cachedActive = parseNonNegativeStat(cached?.activeUsers);
  const listActive = typeof input.recentlyActiveFromList === 'number' && input.recentlyActiveFromList > 0
    ? Math.floor(input.recentlyActiveFromList)
    : 0;
  const activeUsers = srvActive !== null
    ? (totalUsers > 0 ? Math.min(totalUsers, srvActive) : srvActive)
    : (() => {
        const rawActive = listActive > 0
          ? listActive
          : (topActive !== null && topActive >= 0
              ? topActive
              : (cachedActive !== null && cachedActive >= 0 ? cachedActive : 0));
        return totalUsers > 0 ? Math.min(totalUsers, rawActive) : rawActive;
      })();

  return { activeUsers, totalUsers, totalVisits };
}

export function formatInr(value: unknown, decimals: number = 0): string {
  const num = Number(value);
  const safe = Number.isFinite(num) ? Math.max(0, num) : 0;
  if (decimals > 0) {
    return safe.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return Math.round(safe).toLocaleString('en-IN');
}

export function sanitizePdfText(value: unknown, fallback: string = '-'): string {
  if (value === null || value === undefined) return fallback;
  const normalized = String(value)
    .replace(/₹/g, 'Rs. ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '|')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized || fallback;
}

export function parseDurationMinutesFromLabel(raw: unknown): number {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === '-') return 0;
  const hhmmss = s.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (hhmmss) {
    if (hhmmss[3] !== undefined) {
      return Number(hhmmss[1]) * 60 + Number(hhmmss[2]) + Number(hhmmss[3]) / 60;
    }
    return Number(hhmmss[1]) + Number(hhmmss[2]) / 60;
  }
  const mMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b/);
  const sMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/);
  if (mMatch || sMatch) {
    return (mMatch ? Number(mMatch[1]) : 0) + (sMatch ? Number(sMatch[1]) / 60 : 0);
  }
  const plain = parseFloat(s);
  return Number.isFinite(plain) && plain > 0 ? plain : 0;
}

export interface DualTimeSpeedSummary {
  adminMinutes: number;
  userMinutes: number;
  adminGrossWpm: number;
  adminNetWpm: number;
  userGrossWpm: number;
  userNetWpm: number;
  timeDurationLabel: string;
  timeTakenLabel: string;
}

export function computeDualTimeSpeedSummary(row: Record<string, unknown> | null | undefined): DualTimeSpeedSummary {
  const r = row && typeof row === 'object' ? row : {};
  const rawDuration = r.TimeDuration ?? r.timeDuration ?? '5 Mins';
  const rawTaken = r.TimeTaken ?? r.timeTaken ?? r.TimeUsed ?? r.timeUsed ?? '';

  const parsedAdminMins = parseDurationMinutesFromLabel(rawDuration);
  const adminMinutes = parsedAdminMins > 0 ? parsedAdminMins : 5;

  const parsedUserMins = parseDurationMinutesFromLabel(rawTaken);
  const userMinutes = parsedUserMins > 0 ? parsedUserMins : adminMinutes;

  const accuracy = Math.max(0, Math.min(100, Number(r.AccuracyPercentage ?? r.accuracyPercentage ?? 0) || 0));
  const totalWords = Math.max(0, Number(r.TotalWord ?? r.totalWord ?? r.TotalWordsOriginal ?? r.totalWordsOriginal ?? 0) || 0);
  const totalTyped = Math.max(0, Number(r.TotalTypedWords ?? r.totalTypedWords ?? totalWords) || 0);

  const rawCorrect = r.CorrectWords ?? r.correctWords;
  const correctWords = (rawCorrect !== undefined && rawCorrect !== null && String(rawCorrect).trim() !== '' && String(rawCorrect).trim() !== '-')
    ? Math.max(0, Number(rawCorrect) || 0)
    : Math.round((accuracy / 100) * (totalWords || totalTyped));

  const explicitAdminGross = Number(r.GrossSpeed ?? r.grossSpeed);
  const explicitAdminNet = Number(r.NetSpeed ?? r.netSpeed);
  const adminGrossWpm = Number.isFinite(explicitAdminGross) && (r.GrossSpeed !== undefined || r.grossSpeed !== undefined)
    ? Math.round(explicitAdminGross)
    : Math.round(totalTyped / adminMinutes);
  const adminNetWpm = Number.isFinite(explicitAdminNet) && (r.NetSpeed !== undefined || r.netSpeed !== undefined)
    ? Math.round(explicitAdminNet)
    : Math.round(correctWords / adminMinutes);

  const safeUserDivisor = Math.max(0.01, userMinutes);
  const explicitUserGross = Number(r.userTimeGrossSpeed ?? r.GrossSpeedUserTime ?? r.grossSpeedUserTime);
  const explicitUserNet = Number(r.userTimeNetSpeed ?? r.NetSpeedUserTime ?? r.netSpeedUserTime);
  const derivedUserGross = totalTyped > 0
    ? Math.round((totalTyped / safeUserDivisor) * 10) / 10
    : adminGrossWpm;
  const derivedUserNet = (parsedUserMins > 0 && correctWords >= 0 && totalTyped > 0)
    ? Math.round((correctWords / safeUserDivisor) * 10) / 10
    : (parsedUserMins > 0 && totalTyped > 0 ? Math.max(0, Math.round((derivedUserGross * (accuracy / 100)) * 10) / 10) : adminNetWpm);

  const userGrossWpm = Number.isFinite(explicitUserGross) && explicitUserGross >= 0
    ? explicitUserGross
    : derivedUserGross;
  const userNetWpm = Number.isFinite(explicitUserNet) && explicitUserNet >= 0
    ? explicitUserNet
    : derivedUserNet;

  return {
    adminMinutes,
    userMinutes,
    adminGrossWpm,
    adminNetWpm,
    userGrossWpm,
    userNetWpm,
    timeDurationLabel: String(rawDuration || `${adminMinutes} Mins`).trim() || `${adminMinutes} Mins`,
    timeTakenLabel: String(rawTaken || '').trim() && String(rawTaken).trim() !== '-'
      ? String(rawTaken).trim()
      : `${Math.round(userMinutes * 100) / 100} mins`,
  };
}

export interface HomeworkDateSelectionInput {
  todayDate: string;
  currentSelectedDate?: string;
  userExplicitlySelected?: boolean;
  availableDates: string[];
}

export interface HomeworkDateSelectionResult {
  targetDate: string;
  keepUserSelection: boolean;
}

/**
 * Resolves which date the Daily Homework Tracker should display.
 * Always defaults to today's date automatically on load — even when today has
 * 0 homeworks — and only switches to another date if the user explicitly picked
 * an uploaded date from the calendar/shortcut and it still has homework.
 */
export function resolveHomeworkDateSelection(input: HomeworkDateSelectionInput): HomeworkDateSelectionResult {
  const today = String(input?.todayDate || '').trim();
  const current = String(input?.currentSelectedDate || '').trim();
  const availSet = new Set(
    (Array.isArray(input?.availableDates) ? input.availableDates : [])
      .map((d) => String(d || '').trim())
      .filter(Boolean)
  );
  if (input?.userExplicitlySelected && current && availSet.has(current)) {
    return { targetDate: current, keepUserSelection: true };
  }
  return { targetDate: today, keepUserSelection: false };
}

