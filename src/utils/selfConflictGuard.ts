/**
 * Self-Conflict / Integrity Guard for Dual-Role Staff & Batch Monitors.
 * Promoted students who also serve as Staff/Admin/Batch Monitor use the Admin Panel directly
 * (no separate mode switcher needed), and must NOT approve, grade, or modify their own records.
 */

export type SelfConflictActionType =
  | 'fee_verify'
  | 'book_order_update'
  | 'shorthand_pad_review'
  | 'live_test_rank_edit';

export interface SelfConflictCheckInput {
  actorUserId?: string;
  actorEmail?: string;
  actorRole?: string;
  targetUserId?: string;
  targetEmail?: string;
  action: SelfConflictActionType;
}

export interface SelfConflictCheckResult {
  allowed: boolean;
  isSelfAction: boolean;
  reason: string;
}

function normId(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

export function isSamePortalAccount(
  actorUserId: unknown,
  actorEmail: unknown,
  targetUserId: unknown,
  targetEmail: unknown,
): boolean {
  const aId = normId(actorUserId);
  const tId = normId(targetUserId);
  if (aId && tId && aId === tId) return true;

  const aMail = normId(actorEmail);
  const tMail = normId(targetEmail);
  if (aMail && tMail && aMail.includes('@') && aMail === tMail) return true;

  return false;
}

const ACTION_LABELS: Record<SelfConflictActionType, string> = {
  fee_verify: 'verify or approve your own fee payment',
  book_order_update: 'approve, update, or refund your own book order',
  shorthand_pad_review: 'review or grade your own shorthand pad submission',
  live_test_rank_edit: 'modify your own live test attempt or rank',
};

export function checkSelfConflictAction(input: SelfConflictCheckInput): SelfConflictCheckResult {
  const self = isSamePortalAccount(
    input.actorUserId,
    input.actorEmail,
    input.targetUserId,
    input.targetEmail,
  );
  if (!self) {
    return { allowed: true, isSelfAction: false, reason: '' };
  }

  const label = ACTION_LABELS[input.action] || 'modify your own record';
  return {
    allowed: false,
    isSelfAction: true,
    reason: `Integrity guard: You cannot ${label}. Ask another Admin or Superadmin to process it.`,
  };
}
