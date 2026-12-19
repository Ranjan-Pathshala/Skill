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

export function formatCleanDurationLabel(raw: unknown, fallbackMins?: number): string {
  const s = String(raw ?? '').trim();
  const useFallback = (): string => {
    if (typeof fallbackMins === 'number' && Number.isFinite(fallbackMins) && fallbackMins > 0) {
      return `${Math.round(fallbackMins * 100) / 100} Mins`;
    }
    return '-';
  };
  if (!s || s === '-' || /^undefined$/i.test(s) || /^null$/i.test(s) || /^auto$/i.test(s) || /^nan\b/i.test(s)) {
    return useFallback();
  }
  let cleaned = s.replace(/\s*\(Submitted\s+at[^)]*\)/gi, '').trim();
  const autoMatch = cleaned.match(/^Auto\s*\(([^)]+?)\)$/i);
  if (autoMatch && autoMatch[1]) {
    cleaned = autoMatch[1].replace(/\s*User\s+Time\b/gi, '').trim();
  }
  if (!cleaned || /^auto$/i.test(cleaned) || /^nan\b/i.test(cleaned)) {
    return useFallback();
  }
  cleaned = cleaned.replace(/^(\d+(?:\.\d+)?)\s*mins?\b/i, '$1 Mins');
  return cleaned || useFallback();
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
    timeDurationLabel: formatCleanDurationLabel(rawDuration, adminMinutes),
    timeTakenLabel: formatCleanDurationLabel(rawTaken, userMinutes),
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

export interface CompletionRateInput {
  matchingWords: number;
  typedWords?: number;
  evaluatedWords?: number;
  fullPassageWords: number;
  explicitTargetWords?: number;
}

export interface CompletionRateResult {
  targetPassageWords: number;
  matchedWords: number;
  unreachedWords: number;
  completionPct: number;
  completionLabel: string;
}

/**
 * Computes Completion Rate against the full/target passage word count (never
 * inflated to 100% by post-cutoff truncation when unreached or mismatched words remain).
 */
export function computeCompletionRateSummary(input: CompletionRateInput): CompletionRateResult {
  const matched = Math.max(0, Math.round(Number(input.matchingWords) || 0));
  const evaluated = Math.max(0, Math.round(Number(input.evaluatedWords) || 0));
  const fullWords = Math.max(0, Math.round(Number(input.fullPassageWords) || 0));
  const explicitTarget = Math.max(0, Math.round(Number(input.explicitTargetWords) || 0));
  const targetPassageWords = explicitTarget > 0 ? explicitTarget : Math.max(fullWords, evaluated);
  const effectiveDenominator = Math.max(0, targetPassageWords);
  const cappedMatched = effectiveDenominator > 0 ? Math.min(matched, effectiveDenominator) : 0;
  const completionPct = effectiveDenominator > 0
    ? Math.min(100, Math.round((cappedMatched / effectiveDenominator) * 1000) / 10)
    : 0;
  const unreachedWords = Math.max(0, fullWords - evaluated);
  return {
    targetPassageWords: effectiveDenominator,
    matchedWords: cappedMatched,
    unreachedWords,
    completionPct,
    completionLabel: `${completionPct % 1 === 0 ? completionPct.toFixed(0) : completionPct.toFixed(1)}%`,
  };
}

/**
 * Detects contiguous line-skip omission streaks strictly within the candidate's
 * typed/matched passage span. Unreached reference words beyond the candidate's
 * final matched token (due to time expiry) are never flagged as a mid-test line-skip.
 */
export function computeTypedSpanLineSkipStreak(
  refTokens: readonly string[],
  typedTokens: readonly string[],
  minStreakThreshold: number = 7
): number {
  const norm = (w: unknown) =>
    String(w ?? '')
      .toLowerCase()
      .replace(/^[^a-z0-9\u0900-\u097F]+|[^a-z0-9\u0900-\u097F]+$/g, '');
  const ref = (Array.isArray(refTokens) ? refTokens : []).map(norm).filter(Boolean);
  const typed = (Array.isArray(typedTokens) ? typedTokens : []).map(norm).filter(Boolean);
  if (ref.length === 0 || typed.length === 0) return 0;

  // Cap matrix size cleanly for huge passages while covering full typed span + lookahead
  const maxRef = Math.min(ref.length, Math.max(typed.length + 120, 400));
  const m = maxRef;
  const n = Math.min(typed.length, 2500);
  const stride = n + 1;
  const dp = new Int32Array((m + 1) * stride);

  for (let i = 1; i <= m; i++) {
    const rw = ref[i - 1];
    const rowOff = i * stride;
    const prevOff = (i - 1) * stride;
    for (let j = 1; j <= n; j++) {
      if (rw === typed[j - 1]) {
        dp[rowOff + j] = dp[prevOff + (j - 1)] + 1;
      } else {
        const up = dp[prevOff + j];
        const left = dp[rowOff + (j - 1)];
        dp[rowOff + j] = up >= left ? up : left;
      }
    }
  }

  // Trim reference end to the optimal reached index within typed span
  let bestReachedM = 0;
  const bestScore = dp[m * stride + n];
  for (let r = m; r >= 1; r--) {
    if (dp[r * stride + n] === bestScore && r > 0 && dp[r * stride + n] > dp[(r - 1) * stride + n]) {
      bestReachedM = r;
      break;
    }
  }
  if (bestReachedM === 0) return 0;

  const matchedRefIndices = new Uint8Array(bestReachedM);
  let i = bestReachedM;
  let j = n;
  while (i > 0 && j > 0) {
    if (ref[i - 1] === typed[j - 1]) {
      matchedRefIndices[i - 1] = 1;
      i--;
      j--;
    } else if (dp[(i - 1) * stride + j] >= dp[i * stride + (j - 1)]) {
      i--;
    } else {
      j--;
    }
  }

  let currentGap = 0;
  let maxGap = 0;
  for (let k = 0; k < bestReachedM; k++) {
    if (matchedRefIndices[k] === 0) {
      currentGap++;
      if (currentGap > maxGap) maxGap = currentGap;
    } else {
      currentGap = 0;
    }
  }
  return maxGap >= minStreakThreshold ? maxGap : 0;
}

export interface TelemetryCheckpoint {
  elapsedMs: number;
  words: number;
  errors: number;
}

export interface MinuteTelemetrySlice {
  minute: number;
  wpm: number;
  cumWpm: number;
  cumWords: number;
  errors: number;
}

/**
 * Aggregates frequent live polling checkpoints (e.g. every 15s) into clean
 * 1-minute slices (M1..MN) spanning the full recorded test duration.
 */
export function aggregateMinuteTelemetryCheckpoints(
  checkpoints: readonly TelemetryCheckpoint[]
): MinuteTelemetrySlice[] {
  const list = (Array.isArray(checkpoints) ? checkpoints : [])
    .filter((c) => c && Number.isFinite(c.elapsedMs) && c.elapsedMs > 0)
    .slice()
    .sort((a, b) => a.elapsedMs - b.elapsedMs);
  if (list.length === 0) return [];

  const maxElapsedMs = list[list.length - 1].elapsedMs;
  const totalMinutes = Math.max(1, Math.ceil(maxElapsedMs / 60000));
  const slices: MinuteTelemetrySlice[] = [];

  let prevEndWords = 0;
  let prevEndErrors = 0;
  let prevEndMs = 0;

  for (let m = 1; m <= totalMinutes; m++) {
    const targetEndMs = m * 60000;
    // Pick the checkpoint closest to the end of minute m (at or before targetEndMs, or latest overall on final partial minute)
    let chosen = list.filter((c) => c.elapsedMs > prevEndMs && c.elapsedMs <= targetEndMs).pop();
    if (!chosen && m === totalMinutes) {
      chosen = list[list.length - 1];
    }
    if (!chosen) {
      // Carry forward if a polling tick was skipped inside this minute
      const priorOrNext = list.filter((c) => c.elapsedMs <= targetEndMs).pop();
      const endWords = priorOrNext ? Math.max(prevEndWords, Math.round(priorOrNext.words)) : prevEndWords;
      const endErrors = priorOrNext ? Math.max(prevEndErrors, Math.round(priorOrNext.errors)) : prevEndErrors;
      const deltaWords = Math.max(0, endWords - prevEndWords);
      const cumMins = Math.max(0.25, Math.min(targetEndMs, maxElapsedMs) / 60000);
      slices.push({
        minute: m,
        wpm: deltaWords,
        cumWpm: Math.round(endWords / cumMins),
        cumWords: endWords,
        errors: Math.max(0, endErrors - prevEndErrors),
      });
      prevEndWords = endWords;
      prevEndErrors = endErrors;
      prevEndMs = targetEndMs;
      continue;
    }

    const endWords = Math.max(prevEndWords, Math.round(chosen.words));
    const endErrors = Math.max(prevEndErrors, Math.round(chosen.errors));
    const windowMs = Math.max(15000, chosen.elapsedMs - prevEndMs);
    const windowMins = Math.min(1, windowMs / 60000);
    const deltaWords = Math.max(0, endWords - prevEndWords);
    const minuteWpm = m < totalMinutes
      ? deltaWords
      : Math.round(deltaWords / Math.max(0.25, windowMins));
    const cumMins = Math.max(0.25, chosen.elapsedMs / 60000);

    slices.push({
      minute: m,
      wpm: minuteWpm,
      cumWpm: Math.round(endWords / cumMins),
      cumWords: endWords,
      errors: Math.max(0, endErrors - prevEndErrors),
    });

    prevEndWords = endWords;
    prevEndErrors = endErrors;
    prevEndMs = chosen.elapsedMs;
  }

  return slices;
}

export function computeMonthlyAttendanceRate(input: {
  activeDaysCount: number;
  daysInMonth: number;
  isCurrentMonth: boolean;
  isFutureMonth?: boolean;
  elapsedDaysInMonth: number;
}): { denominatorDays: number; attendancePct: number; basisLabel: string } {
  const daysInMonth = Math.max(1, Math.round(Number(input.daysInMonth) || 30));
  const active = Math.max(0, Math.round(Number(input.activeDaysCount) || 0));
  if (input.isFutureMonth) {
    return { denominatorDays: daysInMonth, attendancePct: 0, basisLabel: 'upcoming' };
  }
  const denom = input.isCurrentMonth
    ? Math.max(1, Math.min(daysInMonth, Math.round(Number(input.elapsedDaysInMonth) || 1)))
    : daysInMonth;
  const pct = Math.min(100, Math.round((active / denom) * 100));
  return {
    denominatorDays: denom,
    attendancePct: pct,
    basisLabel: input.isCurrentMonth ? `${active}/${denom} days elapsed` : `${active}/${denom} days of full month`,
  };
}


