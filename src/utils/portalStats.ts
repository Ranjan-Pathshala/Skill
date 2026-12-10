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
  const rawActive = srvActive !== null && srvActive > 0
    ? srvActive
    : (listActive > 0
        ? listActive
        : (topActive !== null && topActive > 0
            ? topActive
            : (cachedActive !== null && cachedActive > 0 ? cachedActive : 1)));
  const activeUsers = totalUsers > 0 ? Math.min(totalUsers, Math.max(1, rawActive)) : Math.max(1, rawActive);

  return { activeUsers, totalUsers, totalVisits };
}
