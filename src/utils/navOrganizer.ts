/**
 * Pure navigation & Admin module organization helpers.
 * Supports instant sidebar quick-jump search and grouped Admin Control Center filtering
 * without hiding or breaking any existing tab route or permission check.
 */

export type AdminModuleGroupKey = 'all' | 'content' | 'students' | 'comms' | 'system';

export const ADMIN_MODULE_GROUP_MAP: Record<string, Exclude<AdminModuleGroupKey, 'all'>> = {
  content: 'content',
  livetests: 'content',
  evaluation: 'content',
  books: 'content',
  subtabs: 'content',
  users: 'students',
  fees: 'students',
  'attendance-matrix': 'students',
  leaderboard: 'students',
  'scheduled-alerts': 'comms',
  'batch-discussion': 'comms',
  'outline-replies': 'comms',
  'feedback-admin': 'comms',
  banner: 'comms',
  logs: 'system',
  'enterprise-ops': 'system',
  'power-suite': 'system',
};

export function getAdminModuleGroup(subtabKey: string): Exclude<AdminModuleGroupKey, 'all'> {
  const key = String(subtabKey || '').trim().toLowerCase();
  return ADMIN_MODULE_GROUP_MAP[key] || 'system';
}

export function normalizeFilterQuery(raw: unknown): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9&\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesNavigationQuery(label: string, key: string, query: string): boolean {
  const q = normalizeFilterQuery(query);
  if (!q) return true;
  const hay = normalizeFilterQuery(`${label} ${key}`);
  const tokens = q.split(' ').filter(Boolean);
  return tokens.every((tok) => hay.includes(tok));
}

export interface AdminModuleFilterInput {
  subtabKey: string;
  label: string;
  activeGroup: AdminModuleGroupKey;
  query: string;
}

export function matchesAdminModuleFilter(input: AdminModuleFilterInput): boolean {
  const key = String(input?.subtabKey || '').trim().toLowerCase();
  const activeGroup = input?.activeGroup || 'all';
  if (activeGroup !== 'all' && getAdminModuleGroup(key) !== activeGroup) {
    return false;
  }
  return matchesNavigationQuery(String(input?.label || ''), key, String(input?.query || ''));
}

export function computeAdminGroupCounts(
  subtabKeys: ReadonlyArray<string>
): Record<AdminModuleGroupKey, number> {
  const counts: Record<AdminModuleGroupKey, number> = {
    all: 0,
    content: 0,
    students: 0,
    comms: 0,
    system: 0,
  };
  for (const rawKey of subtabKeys || []) {
    const k = String(rawKey || '').trim().toLowerCase();
    if (!k) continue;
    counts.all += 1;
    counts[getAdminModuleGroup(k)] += 1;
  }
  return counts;
}

export interface WorkspaceDockInput {
  viewportWidth: number;
  isLaptopMenuUserHidden: boolean;
  isImmersiveNavLocked: boolean;
  activeTab: string;
  isAuthenticated: boolean;
}

export function shouldDockStudentWorkspaceNav(input: WorkspaceDockInput): boolean {
  if (!input?.isAuthenticated) return false;
  if (Number(input?.viewportWidth || 0) < 1024) return false;
  if (input?.isImmersiveNavLocked) return false;
  if (input?.isLaptopMenuUserHidden) return false;
  const active = String(input?.activeTab || '').trim().toLowerCase();
  if (active === 'admin' || active === 'analytics') return false;
  return true;
}

