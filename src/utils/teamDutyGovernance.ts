/**
 * Pure Multi-Role & Duty Governance Helpers for RP Skill | Ranjan Pathshala.
 *
 * Non-negotiable product invariants honored here:
 *  - Owner (Superadmin) decides every granular permission per person.
 *  - One person can simultaneously hold Student + Staff Material Uploader +
 *    Batch Monitor (+ Admin) on a single login — NO mode/role switcher.
 *  - ALL roles (including Staff, Monitor, Admin & Superadmin) stay included
 *    in competitive test rankings and leaderboards.
 *  - Physical Books & Courier Delivery remain enabled (online-only institute
 *    with door-step courier shipping & instant digital eBooks).
 */

import { isUserBatchMonitor, resolveMonitoredBatchesForUser, type PortalUserRoleLike } from './batchMonitorRole';

export interface DutyGovernanceFlags {
  dutyUploadStaff: boolean;
  dutyMonitorCopy: boolean;
  requireDraftApproval: boolean;
  allowStudentPii: boolean;
  dutyFreeAccess: boolean;
  dutyPaused: boolean;
}

export const DEFAULT_DUTY_GOVERNANCE_FLAGS: Readonly<DutyGovernanceFlags> = Object.freeze({
  dutyUploadStaff: false,
  dutyMonitorCopy: false,
  requireDraftApproval: false,
  allowStudentPii: false,
  dutyFreeAccess: false,
  dutyPaused: false,
});

export const DUTY_PERMISSION_SEGMENT_KEYS: ReadonlyArray<string> = [
  'DUTY_UPLOAD_STAFF=',
  'DUTY_MONITOR_COPY=',
  'REQUIRE_DRAFT_APPROVAL=',
  'ALLOW_STUDENT_PII=',
  'DUTY_FREE_ACCESS=',
  'DUTY_PAUSED=',
];

export const ONLINE_SUPPORT_HOURS_SUMMARY =
  'Online Support: Mon–Sat, 10:00 AM – 7:00 PM IST · Typical reply within 24 hrs · 100% Online Portal';

export const CURRENT_STAFF_PLEDGE_VERSION = '2026.1';

export const COPY_CLAIM_LOCK_MS = 30 * 60 * 1000; // 30 minutes
export const COPY_EDIT_LOCK_MS = 2 * 60 * 60 * 1000; // 2 hours
export const TRASH_RETENTION_DAYS = 30;

export const COPY_CHECK_RUBRIC_TAGS: ReadonlyArray<{ id: string; label: string; remark: string }> = [
  { id: 'outline-clean', label: 'Clean Outlines', remark: 'Outlines are neat and readable. Keep this consistency.' },
  { id: 'stroke-prop', label: 'Fix Stroke Length', remark: 'Check half/double stroke proportions carefully.' },
  { id: 'vowel-pos', label: 'Vowel Position', remark: 'Review vowel placement (1st/2nd/3rd position).' },
  { id: 'punctuation', label: 'Punctuation Miss', remark: 'Watch commas and full stops during transcription.' },
  { id: 'phrase-join', label: 'Use Phrasing', remark: 'Join common short forms/phrases for faster speed.' },
  { id: 'spelling', label: 'Spelling Check', remark: 'Double-check spelling & singular/plural endings.' },
  { id: 'speed-ready', label: 'Exam Speed Ready', remark: 'Good accuracy and pacing — ready for higher WPM.' },
  { id: 'needs-redo', label: 'Redo Once', remark: 'Please rewrite the marked words 5 times and re-upload.' },
];

function parseOneZeroFlag(raw: string): boolean {
  const v = String(raw || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

/**
 * Extracts Owner-controlled multi-role & duty governance switches from the
 * existing semicolon-delimited admin permission string. Backwards compatible:
 * missing keys safely default to `false` so existing admins keep working unchanged.
 */
export function parseDutyGovernanceFlags(rawPermsStr: unknown): DutyGovernanceFlags {
  const str = String(rawPermsStr || '').trim();
  const out: DutyGovernanceFlags = { ...DEFAULT_DUTY_GOVERNANCE_FLAGS };
  if (!str || str === '-' || str.toUpperCase() === 'ALL' || str === '*') {
    return out;
  }
  const segs = str.split(';');
  for (const seg of segs) {
    const clean = seg.trim();
    if (!clean) continue;
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = clean.slice(0, eqIdx).trim().toUpperCase();
    const val = clean.slice(eqIdx + 1).trim();
    if (key === 'DUTY_UPLOAD_STAFF') out.dutyUploadStaff = parseOneZeroFlag(val);
    else if (key === 'DUTY_MONITOR_COPY') out.dutyMonitorCopy = parseOneZeroFlag(val);
    else if (key === 'REQUIRE_DRAFT_APPROVAL') out.requireDraftApproval = parseOneZeroFlag(val);
    else if (key === 'ALLOW_STUDENT_PII') out.allowStudentPii = parseOneZeroFlag(val);
    else if (key === 'DUTY_FREE_ACCESS') out.dutyFreeAccess = parseOneZeroFlag(val);
    else if (key === 'DUTY_PAUSED') out.dutyPaused = parseOneZeroFlag(val);
  }
  return out;
}

/**
 * Serializes only enabled duty governance flags as semicolon-separated `KEY=1`
 * segments so existing permission strings stay compact and clean.
 */
export function serializeDutyGovernanceFlags(flags: Partial<DutyGovernanceFlags> | null | undefined): string {
  if (!flags || typeof flags !== 'object') return '';
  const parts: string[] = [];
  if (flags.dutyUploadStaff) parts.push('DUTY_UPLOAD_STAFF=1');
  if (flags.dutyMonitorCopy) parts.push('DUTY_MONITOR_COPY=1');
  if (flags.requireDraftApproval) parts.push('REQUIRE_DRAFT_APPROVAL=1');
  if (flags.allowStudentPii) parts.push('ALLOW_STUDENT_PII=1');
  if (flags.dutyFreeAccess) parts.push('DUTY_FREE_ACCESS=1');
  if (flags.dutyPaused) parts.push('DUTY_PAUSED=1');
  return parts.join(';');
}

export interface MultiRoleUserLike extends PortalUserRoleLike {
  adminPermissions?: string;
  AdminPermissions?: string;
  batch?: string;
  Batch?: string;
}

export interface MultiRoleResolution {
  primaryRole: 'superadmin' | 'admin' | 'monitor' | 'member' | 'user';
  dutyTags: string[];
  isStudent: boolean;
  isStaffUploader: boolean;
  isBatchMonitor: boolean;
  isAdmin: boolean;
  isSuperadmin: boolean;
  isDutyPaused: boolean;
  monitoredBatches: string[];
  /** Always true: Staff, Monitor, Admin & Superadmin attempts stay ranked. */
  includedInRankings: true;
  flags: DutyGovernanceFlags;
}

/**
 * Resolves all concurrent roles & duty tags held by one account on a single login.
 * Never excludes any role from competitive leaderboards/rankings.
 */
export function resolveUserMultiRoles(
  user: MultiRoleUserLike | null | undefined,
  batchMonitorsMap?: Record<string, unknown> | null,
): MultiRoleResolution {
  if (!user) {
    return {
      primaryRole: 'user',
      dutyTags: ['Student'],
      isStudent: true,
      isStaffUploader: false,
      isBatchMonitor: false,
      isAdmin: false,
      isSuperadmin: false,
      isDutyPaused: false,
      monitoredBatches: [],
      includedInRankings: true,
      flags: { ...DEFAULT_DUTY_GOVERNANCE_FLAGS },
    };
  }
  const roleLow = String(user.role || user.Role || 'user').trim().toLowerCase();
  const rawPerms = user.adminPermissions ?? user.AdminPermissions ?? '';
  const flags = parseDutyGovernanceFlags(rawPerms);
  const monitoredBatches = resolveMonitoredBatchesForUser(user, batchMonitorsMap);
  const isSuperadmin = roleLow === 'superadmin';
  const isAdmin = roleLow === 'admin' || isSuperadmin;
  const isDutyPaused = !isSuperadmin && flags.dutyPaused;
  const isStaffUploader = isSuperadmin || (!isDutyPaused && (flags.dutyUploadStaff || roleLow === 'admin'));
  const isBatchMonitor =
    isSuperadmin ||
    (!isDutyPaused && (flags.dutyMonitorCopy || isUserBatchMonitor(user, batchMonitorsMap)));
  const isStudent = true; // Every account (including staff, monitors & superadmin) can study & appear in rankings.

  let primaryRole: MultiRoleResolution['primaryRole'] = 'user';
  if (isSuperadmin) primaryRole = 'superadmin';
  else if (roleLow === 'admin') primaryRole = 'admin';
  else if (isBatchMonitor) primaryRole = 'monitor';
  else if (roleLow === 'member' || user.isMemberAllAccess === true) primaryRole = 'member';

  const dutyTags: string[] = [];
  if (isSuperadmin) dutyTags.push('Superadmin (Owner)');
  else if (roleLow === 'admin') dutyTags.push('Admin');
  if (!isSuperadmin && isStaffUploader) dutyTags.push('Staff Uploader');
  if (!isSuperadmin && isBatchMonitor) dutyTags.push('Batch Monitor');
  if (isStudent) dutyTags.push('Student');
  if (isDutyPaused) dutyTags.push('Duties Paused');

  return {
    primaryRole,
    dutyTags,
    isStudent,
    isStaffUploader,
    isBatchMonitor,
    isAdmin,
    isSuperadmin,
    isDutyPaused,
    monitoredBatches,
    includedInRankings: true,
    flags,
  };
}

export interface CopyClaimAccessInput {
  actorUserId?: string;
  actorEmail?: string;
  actorRole?: string;
  actorDutyPaused?: boolean;
  targetUserId?: string;
  targetEmail?: string;
  copyRecord?: {
    claimedBy?: string;
    claimedAtMs?: number;
    reviewedBy?: string;
    reviewedAtMs?: number;
    reviewStatus?: string;
  } | null;
  nowMs?: number;
}

/**
 * Enforces online copy-check governance rules:
 *  - Paused duty accounts cannot claim or review.
 *  - Dual-role staff/monitors can NEVER check or claim their own copy.
 *  - Active claim lock held by another monitor blocks duplicate checking for 30 min.
 *  - Completed reviews are locked from edits after 2 hours (Superadmin can override).
 */
export function checkCopyClaimAccess(input: CopyClaimAccessInput): {
  allowed: boolean;
  code: 'OK' | 'PAUSED' | 'SELF_CHECK' | 'CLAIMED_BY_OTHER' | 'EDIT_WINDOW_EXPIRED';
  reason: string;
} {
  const actorUid = String(input.actorUserId || '').trim().toLowerCase();
  const actorEmail = String(input.actorEmail || '').trim().toLowerCase();
  const actorRole = String(input.actorRole || '').trim().toLowerCase();
  const isSuperadmin = actorRole === 'superadmin';
  const targetUid = String(input.targetUserId || '').trim().toLowerCase();
  const targetEmail = String(input.targetEmail || '').trim().toLowerCase();
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

  if (!isSuperadmin && input.actorDutyPaused) {
    return {
      allowed: false,
      code: 'PAUSED',
      reason: 'Your copy-checking duty access is currently paused by the Owner.',
    };
  }

  const sameUid = Boolean(actorUid && targetUid && actorUid === targetUid);
  const sameEmail = Boolean(actorEmail && targetEmail && targetEmail !== '-' && actorEmail === targetEmail);
  if ((sameUid || sameEmail) && !isSuperadmin) {
    return {
      allowed: false,
      code: 'SELF_CHECK',
      reason: 'Self-check blocked: you cannot claim or review your own uploaded copy.',
    };
  }

  const rec = input.copyRecord || null;
  if (rec) {
    const claimedBy = String(rec.claimedBy || '').trim().toLowerCase();
    const claimedAtMs = Number(rec.claimedAtMs || 0);
    if (!isSuperadmin && claimedBy && claimedBy !== actorUid && claimedAtMs > 0) {
      if (nowMs - claimedAtMs < COPY_CLAIM_LOCK_MS) {
        const minsLeft = Math.max(1, Math.ceil((COPY_CLAIM_LOCK_MS - (nowMs - claimedAtMs)) / 60000));
        return {
          allowed: false,
          code: 'CLAIMED_BY_OTHER',
          reason: `This copy is currently being checked by another monitor (${minsLeft} min lock left).`,
        };
      }
    }

    const statusUp = String(rec.reviewStatus || '').trim().toUpperCase();
    const reviewedAtMs = Number(rec.reviewedAtMs || 0);
    const isResolved = statusUp === 'REVIEWED' || statusUp === 'APPROVED' || statusUp === 'REJECTED';
    if (!isSuperadmin && isResolved && reviewedAtMs > 0 && nowMs - reviewedAtMs > COPY_EDIT_LOCK_MS) {
      return {
        allowed: false,
        code: 'EDIT_WINDOW_EXPIRED',
        reason: 'Review edit window (2 hours) has closed. Ask the Owner to reopen if a change is needed.',
      };
    }
  }

  return { allowed: true, code: 'OK', reason: '' };
}

/**
 * Masks student email & mobile for staff/monitors unless the Owner granted
 * `ALLOW_STUDENT_PII=1` (Superadmin always sees unmasked fields).
 */
export function maskStudentPiiForRole<T extends Record<string, unknown>>(
  record: T,
  opts: { isSuperadmin?: boolean; allowPii?: boolean },
): T {
  if (!record || typeof record !== 'object') return record;
  if (opts?.isSuperadmin || opts?.allowPii) return { ...record };

  const maskEmail = (raw: unknown): string => {
    const s = String(raw || '').trim();
    const at = s.indexOf('@');
    if (at <= 0) return s ? '***' : '';
    const local = s.slice(0, at);
    const domain = s.slice(at);
    return `${local.slice(0, Math.min(2, local.length))}***${domain}`;
  };

  const maskPhone = (raw: unknown): string => {
    const digits = String(raw || '').replace(/\D+/g, '');
    if (digits.length < 4) return raw ? '******' : '';
    return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
  };

  const copy: Record<string, unknown> = { ...record };
  for (const k of ['email', 'Email', 'studentEmail', 'StudentEmail']) {
    if (copy[k] !== undefined && copy[k] !== '') copy[k] = maskEmail(copy[k]);
  }
  for (const k of ['mobile', 'Mobile', 'phone', 'Phone', 'whatsapp', 'WhatsApp']) {
    if (copy[k] !== undefined && copy[k] !== '') copy[k] = maskPhone(copy[k]);
  }
  return copy as T;
}

/**
 * Pre-publish URL sanity validator for online audio, video, PDF, and Meet links.
 */
export function validateOnlineMediaLinkBasic(rawUrl: unknown): {
  valid: boolean;
  normalizedUrl: string;
  hostKind: 'drive' | 'youtube' | 'meet' | 'https' | 'invalid';
  warning: string;
} {
  const s = String(rawUrl || '').trim();
  if (!s) {
    return { valid: false, normalizedUrl: '', hostKind: 'invalid', warning: 'Please enter a link before publishing.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    return { valid: false, normalizedUrl: '', hostKind: 'invalid', warning: 'Link format is invalid. Start with https://' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, normalizedUrl: '', hostKind: 'invalid', warning: 'Only http:// or https:// links are allowed.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'http:' && host !== 'localhost' && host !== '127.0.0.1') {
    return { valid: true, normalizedUrl: parsed.toString(), hostKind: 'https', warning: 'Prefer https:// so browsers do not block playback.' };
  }
  if (host.includes('drive.google.com') || host.includes('docs.google.com')) {
    return {
      valid: true,
      normalizedUrl: parsed.toString(),
      hostKind: 'drive',
      warning: 'Confirm Drive sharing is set to "Anyone with the link can view".',
    };
  }
  if (host.includes('youtube.com') || host.includes('youtu.be')) {
    return { valid: true, normalizedUrl: parsed.toString(), hostKind: 'youtube', warning: '' };
  }
  if (host.includes('meet.google.com') || host.includes('zoom.us')) {
    return { valid: true, normalizedUrl: parsed.toString(), hostKind: 'meet', warning: '' };
  }
  return { valid: true, normalizedUrl: parsed.toString(), hostKind: 'https', warning: '' };
}

export function isConfidentialityPledgeCurrent(
  pledgeRecord: { version?: string; acceptedAt?: string } | null | undefined,
  minVersion: string = CURRENT_STAFF_PLEDGE_VERSION,
): boolean {
  if (!pledgeRecord || !pledgeRecord.acceptedAt) return false;
  return String(pledgeRecord.version || '').trim() === String(minVersion || '').trim();
}

export function canRestoreTrashItem(
  item: { deletedAt?: string | number; deletedAtMs?: number } | null | undefined,
  nowMs: number = Date.now(),
  retentionDays: number = TRASH_RETENTION_DAYS,
): { restorable: boolean; daysRemaining: number } {
  if (!item) return { restorable: false, daysRemaining: 0 };
  const rawTs = item.deletedAtMs ?? item.deletedAt;
  const deletedMs = typeof rawTs === 'number' ? rawTs : Date.parse(String(rawTs || ''));
  if (!Number.isFinite(deletedMs) || deletedMs <= 0) {
    return { restorable: false, daysRemaining: 0 };
  }
  const windowMs = Math.max(1, retentionDays) * 86400000;
  const elapsed = nowMs - deletedMs;
  if (elapsed > windowMs) {
    return { restorable: false, daysRemaining: 0 };
  }
  const daysRemaining = Math.max(0, Math.ceil((windowMs - elapsed) / 86400000));
  return { restorable: true, daysRemaining };
}

export interface TeamAccountabilityRow {
  actorId: string;
  actorName: string;
  uploadsCount: number;
  copiesCheckedCount: number;
  lastActiveIso: string;
}

export function summarizeTeamAccountability(input: {
  uploadLogs?: Array<{ actorId?: string; actorName?: string; timestamp?: string }>;
  copyReviews?: Array<{ reviewerId?: string; reviewerName?: string; reviewedAt?: string }>;
  windowDays?: number;
  nowMs?: number;
}): TeamAccountabilityRow[] {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const windowDays = Math.max(1, Number(input.windowDays || 30));
  const cutoffMs = nowMs - windowDays * 86400000;
  const map = new Map<string, TeamAccountabilityRow>();

  const ensure = (idRaw: unknown, nameRaw: unknown): TeamAccountabilityRow => {
    const id = String(idRaw || 'unknown').trim() || 'unknown';
    const key = id.toLowerCase();
    let row = map.get(key);
    if (!row) {
      row = {
        actorId: id,
        actorName: String(nameRaw || id).trim() || id,
        uploadsCount: 0,
        copiesCheckedCount: 0,
        lastActiveIso: '',
      };
      map.set(key, row);
    }
    return row;
  };

  for (const log of input.uploadLogs || []) {
    const tsMs = Date.parse(String(log.timestamp || ''));
    if (Number.isFinite(tsMs) && tsMs < cutoffMs) continue;
    const row = ensure(log.actorId, log.actorName);
    row.uploadsCount += 1;
    if (log.timestamp && (!row.lastActiveIso || log.timestamp > row.lastActiveIso)) {
      row.lastActiveIso = log.timestamp;
    }
  }

  for (const rev of input.copyReviews || []) {
    const tsMs = Date.parse(String(rev.reviewedAt || ''));
    if (Number.isFinite(tsMs) && tsMs < cutoffMs) continue;
    const row = ensure(rev.reviewerId, rev.reviewerName);
    row.copiesCheckedCount += 1;
    if (rev.reviewedAt && (!row.lastActiveIso || rev.reviewedAt > row.lastActiveIso)) {
      row.lastActiveIso = rev.reviewedAt;
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => (b.uploadsCount + b.copiesCheckedCount) - (a.uploadsCount + a.copiesCheckedCount),
  );
}
