export interface BatchMonitorEntryLike {
  userId?: string;
  UserID?: string;
  email?: string;
  Email?: string;
  userName?: string;
  name?: string;
  designation?: string;
  monitorType?: string;
}

export type CanonicalPortalRole = 'superadmin' | 'admin' | 'monitor' | 'member' | 'user';

export interface PortalUserRoleLike {
  userId?: string;
  UserID?: string;
  email?: string;
  Email?: string;
  role?: string;
  Role?: string;
  isBatchMonitor?: boolean;
  isMonitor?: boolean;
  IsMonitor?: boolean;
  monitoredBatches?: string[];
  isMemberAllAccess?: boolean;
}

function normBatchKey(raw: string): string {
  const clean = String(raw || '').trim();
  const low = clean.toLowerCase();
  if (!low || low === '-') return '';
  if (low === 'rp-trial') return 'RP-Trail';
  return clean;
}

/**
 * Returns the deduplicated list of batches where the given user is appointed as a Batch Monitor.
 * Combines explicit server-verified `monitoredBatches` with any live `batchMonitorsMap` entries.
 */
export function resolveMonitoredBatchesForUser(
  user: PortalUserRoleLike | null | undefined,
  batchMonitorsMap?: Record<string, unknown> | null,
): string[] {
  if (!user) return [];
  const uidLow = String(user.userId || user.UserID || '').trim().toLowerCase();
  const emailLow = String(user.email || user.Email || '').trim().toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];

  const pushUnique = (raw: string) => {
    const normalized = normBatchKey(raw);
    if (!normalized) return;
    const key = normalized.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(normalized);
    }
  };

  if (Array.isArray(user.monitoredBatches)) {
    for (const b of user.monitoredBatches) pushUnique(b);
  }

  if (batchMonitorsMap && typeof batchMonitorsMap === 'object' && (uidLow || emailLow)) {
    for (const [batchName, rawEntry] of Object.entries(batchMonitorsMap)) {
      const list = Array.isArray(rawEntry) ? rawEntry : (rawEntry ? [rawEntry] : []);
      for (const item of list) {
        if (!item) continue;
        if (typeof item === 'string') {
          if (uidLow && item.trim().toLowerCase() === uidLow) {
            pushUnique(batchName);
            break;
          }
          continue;
        }
        const entry = item as BatchMonitorEntryLike;
        const entryUid = String(entry.userId || entry.UserID || '').trim().toLowerCase();
        const entryEmail = String(entry.email || entry.Email || '').trim().toLowerCase();
        if ((uidLow && entryUid === uidLow) || (emailLow && entryEmail && entryEmail !== '-' && entryEmail === emailLow)) {
          pushUnique(batchName);
          break;
        }
      }
    }
  }

  return out;
}

/**
 * First-class check for whether a user holds Batch Monitor privileges (globally or for a specific batch).
 */
export function isUserBatchMonitor(
  user: PortalUserRoleLike | null | undefined,
  batchMonitorsMap?: Record<string, unknown> | null,
  targetBatch?: string,
): boolean {
  if (!user) return false;
  const roleLow = String(user.role || user.Role || '').trim().toLowerCase();
  const monitored = resolveMonitoredBatchesForUser(user, batchMonitorsMap);

  if (targetBatch) {
    const wantLow = normBatchKey(targetBatch).toLowerCase();
    if (!wantLow) return false;
    return monitored.some((b) => b.toLowerCase() === wantLow);
  }

  if (roleLow === 'monitor' || roleLow === 'batch_monitor') return true;
  if (user.isBatchMonitor === true || user.isMonitor === true || user.IsMonitor === true) return true;
  return monitored.length > 0;
}

/**
 * Resolves the canonical single display/UI role for badges, permissions, and navigation.
 */
export function getCanonicalDisplayRole(
  user: PortalUserRoleLike | null | undefined,
  batchMonitorsMap?: Record<string, unknown> | null,
): CanonicalPortalRole {
  if (!user) return 'user';
  const roleLow = String(user.role || user.Role || 'user').trim().toLowerCase();
  if (roleLow === 'superadmin') return 'superadmin';
  if (roleLow === 'admin') return 'admin';
  if (isUserBatchMonitor(user, batchMonitorsMap)) return 'monitor';
  if (roleLow === 'member' || user.isMemberAllAccess === true) return 'member';
  return 'user';
}
