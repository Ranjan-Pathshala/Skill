/**
 * Pure helpers for an online-only, one-room office run with part-time student-staff.
 * Focus: bursty heavy-duty vs quiet-day queues, output counts (instead of shift clocks),
 * self/peer-approval safety, blind live-test fairness, and mobile-friendly approvals.
 */

export type DutyLoadMode = 'idle' | 'light' | 'heavy';

export interface DutyQueueCounts {
  pendingFees: number;
  pendingOrders: number;
  pendingCopies: number;
  openTickets: number;
  pendingOutlines: number;
  draftUploads: number;
  totalPending: number;
  isQuietDay: boolean;
  mode: DutyLoadMode;
  headline: string;
}

export interface StaffOutputRow {
  actorKey: string;
  actorName: string;
  utrsVerified: number;
  ordersProcessed: number;
  uploadsCount: number;
  copiesChecked: number;
  ticketsReplied: number;
  totalActions: number;
}

export type ApprovalRiskLevel = 'ok' | 'peer_helper' | 'self_blocked';

export interface ApprovalRiskResult {
  level: ApprovalRiskLevel;
  blocked: boolean;
  badge: string;
  message: string;
}

export interface MobileApprovalCardItem {
  id: string;
  kind: 'fee' | 'book';
  studentName: string;
  userId: string;
  batch: string;
  amountInr: number;
  utr: string;
  proofUrl: string;
  ageHours: number;
  risk: ApprovalRiskResult;
}

export interface SessionChecklistItem {
  id: string;
  label: string;
  targetTab: string;
  done: boolean;
}

export const STAFF_MODE_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours

/** Admin tabs hidden from non-superadmin student helpers to avoid clutter & mistakes. */
export const OWNER_ONLY_ADMIN_TABS: ReadonlySet<string> = new Set([
  'subtabs',
  'evaluation',
  'power-suite',
  'logs',
  'banner',
]);

/** Clean 2-lane presets + monitor preset for temporary student-staff helpers. */
export const HELPER_LANE_ALLOWED_TABS: Readonly<Record<string, ReadonlySet<string>>> = {
  approval: new Set(['fees', 'books', 'feedback-admin', 'attendance-matrix']),
  uploader: new Set(['content', 'livetests', 'outline-replies']),
  monitor: new Set(['batch-discussion', 'outline-replies', 'attendance-matrix']),
};

export function normalizeIdKey(val: unknown): string {
  return String(val || '').trim().toLowerCase();
}

export function isSafeHttpsUrl(raw: unknown): boolean {
  const s = String(raw || '').trim();
  return /^https:\/\/[^\s]+$/i.test(s);
}

/**
 * Computes live bursty duty queue counts and classifies the day as idle / light / heavy.
 */
export function computeMyDutyQueueCounts(input: {
  pendingFees?: number;
  pendingOrders?: number;
  pendingCopies?: number;
  openTickets?: number;
  pendingOutlines?: number;
  draftUploads?: number;
}): DutyQueueCounts {
  const pendingFees = Math.max(0, Math.floor(Number(input.pendingFees || 0) || 0));
  const pendingOrders = Math.max(0, Math.floor(Number(input.pendingOrders || 0) || 0));
  const pendingCopies = Math.max(0, Math.floor(Number(input.pendingCopies || 0) || 0));
  const openTickets = Math.max(0, Math.floor(Number(input.openTickets || 0) || 0));
  const pendingOutlines = Math.max(0, Math.floor(Number(input.pendingOutlines || 0) || 0));
  const draftUploads = Math.max(0, Math.floor(Number(input.draftUploads || 0) || 0));

  const totalPending =
    pendingFees + pendingOrders + pendingCopies + openTickets + pendingOutlines + draftUploads;
  const isQuietDay = totalPending === 0;
  const mode: DutyLoadMode = totalPending === 0 ? 'idle' : totalPending >= 12 ? 'heavy' : 'light';

  const headline =
    mode === 'idle'
      ? "No duty right now — you're free to study."
      : mode === 'heavy'
        ? `Heavy session: ${totalPending} items waiting in queue.`
        : `${totalPending} item${totalPending === 1 ? '' : 's'} waiting right now.`;

  return {
    pendingFees,
    pendingOrders,
    pendingCopies,
    openTickets,
    pendingOutlines,
    draftUploads,
    totalPending,
    isQuietDay,
    mode,
    headline,
  };
}

/**
 * Replaces shift-hours summaries with fair task-output counts per staff helper
 * for the selected YYYY-MM period (default: current month).
 */
export function computeStaffOutputLedger(
  auditLogs: ReadonlyArray<Record<string, unknown>>,
  monthPrefix = new Date().toISOString().slice(0, 7),
): StaffOutputRow[] {
  const cleanPrefix = String(monthPrefix || '').trim();
  const buckets = new Map<string, StaffOutputRow>();

  for (const log of auditLogs || []) {
    if (!log || typeof log !== 'object') continue;
    const rawTs = String(log.timestamp || log.Timestamp || log.createdAt || log.CreatedAt || log.date || '').trim();
    if (cleanPrefix && /^\d{4}-\d{2}/.test(rawTs) && !rawTs.startsWith(cleanPrefix)) {
      continue;
    }

    const action = String(log.action || log.Action || log.event || log.Event || '').toLowerCase();
    const details = String(log.details || log.Details || log.message || log.Message || '').toLowerCase();
    const hay = `${action} ${details}`;

    let bucket: 'utr' | 'order' | 'upload' | 'copy' | 'ticket' | '' = '';
    if (/verifyfee|fee.*approv|fee.*reject|fee.*receipt|utr/.test(hay)) bucket = 'utr';
    else if (/bookorder|book.*status|book.*track|book.*refund|dispatch|shipped/.test(hay)) bucket = 'order';
    else if (/uploadmaterial|savematerial|livetest|outline.*reply|savebook|publish/.test(hay)) bucket = 'upload';
    else if (/shorthandpad|copy.*check|copy.*review|reviewpad/.test(hay)) bucket = 'copy';
    else if (/replyfeedback|ticket|feedback.*reply/.test(hay)) bucket = 'ticket';
    if (!bucket) continue;

    const actorName = String(log.actorName || log.ActorName || log.adminName || log.userName || log.actor || log.UserID || 'Staff').trim() || 'Staff';
    const actorKey = normalizeIdKey(log.actorId || log.ActorID || log.actorEmail || actorName);
    if (!actorKey) continue;

    let row = buckets.get(actorKey);
    if (!row) {
      row = {
        actorKey,
        actorName,
        utrsVerified: 0,
        ordersProcessed: 0,
        uploadsCount: 0,
        copiesChecked: 0,
        ticketsReplied: 0,
        totalActions: 0,
      };
      buckets.set(actorKey, row);
    }
    if (bucket === 'utr') row.utrsVerified += 1;
    else if (bucket === 'order') row.ordersProcessed += 1;
    else if (bucket === 'upload') row.uploadsCount += 1;
    else if (bucket === 'copy') row.copiesChecked += 1;
    else if (bucket === 'ticket') row.ticketsReplied += 1;
    row.totalActions += 1;
  }

  return Array.from(buckets.values()).sort((a, b) => b.totalActions - a.totalActions);
}

/**
 * Flags self-approval (blocked for non-superadmin) and peer-helper approvals (visible to Owner).
 */
export function evaluatePeerApprovalRisk(params: {
  callerId?: unknown;
  callerRole?: unknown;
  targetOwnerId?: unknown;
  targetOwnerRole?: unknown;
  itemLabel?: string;
}): ApprovalRiskResult {
  const callerRole = normalizeIdKey(params.callerRole);
  const callerId = normalizeIdKey(params.callerId);
  const ownerId = normalizeIdKey(params.targetOwnerId);
  const ownerRole = normalizeIdKey(params.targetOwnerRole);
  const item = String(params.itemLabel || 'record').trim();

  if (callerRole !== 'superadmin' && callerId && ownerId && callerId === ownerId) {
    return {
      level: 'self_blocked',
      blocked: true,
      badge: 'Self-Approval Blocked',
      message: `You cannot approve or modify your own ${item}. Ask the Owner or another helper.`,
    };
  }

  if (ownerRole === 'admin' || ownerRole === 'superadmin') {
    return {
      level: 'peer_helper',
      blocked: false,
      badge: 'Peer Helper Account',
      message: `This ${item} belongs to a staff/helper account — Owner review recommended.`,
    };
  }

  return { level: 'ok', blocked: false, badge: '', message: '' };
}

/**
 * Keeps upcoming/active Live Tests fair when helpers also compete in rankings:
 * answer keys & full passages stay locked from non-superadmin helpers until the test ends.
 */
export function isLiveTestBlindForHelper(
  test: Record<string, unknown> | null | undefined,
  viewerRole: unknown,
  nowMs = Date.now(),
): { blind: boolean; reason: string } {
  if (!test || typeof test !== 'object') return { blind: false, reason: '' };
  const role = normalizeIdKey(viewerRole);
  if (role === 'superadmin') return { blind: false, reason: '' };

  const flagged = Boolean(
    test.blindUntilEnd === true ||
      String(test.blindUntilEnd || '').toLowerCase() === 'true' ||
      test.blindToHelpers === true ||
      String(test.blindToHelpers || '').toLowerCase() === 'true',
  );
  if (!flagged) return { blind: false, reason: '' };

  const endRaw = String(test.endTime || test.EndTime || test.endsAt || test.endAt || '').trim();
  const endMs = endRaw ? new Date(endRaw).getTime() : NaN;
  if (Number.isFinite(endMs) && nowMs >= endMs) {
    return { blind: false, reason: '' };
  }

  return {
    blind: true,
    reason: 'Blind Until End — passage & answer key stay hidden from helper accounts until this contest ends so rankings remain fair.',
  };
}

/**
 * Evaluates whether a student-helper's elevated Staff Mode session has timed out from inactivity.
 */
export function evaluateStaffModeSession(
  lastActiveMs: number,
  nowMs = Date.now(),
  timeoutMs = STAFF_MODE_IDLE_TIMEOUT_MS,
): { expired: boolean; remainingMins: number; idleMins: number } {
  const safeTimeout = Math.max(60000, Number(timeoutMs) || STAFF_MODE_IDLE_TIMEOUT_MS);
  if (!Number.isFinite(lastActiveMs) || lastActiveMs <= 0) {
    return { expired: false, remainingMins: Math.ceil(safeTimeout / 60000), idleMins: 0 };
  }
  const idleMs = Math.max(0, nowMs - lastActiveMs);
  const expired = idleMs >= safeTimeout;
  return {
    expired,
    remainingMins: expired ? 0 : Math.ceil((safeTimeout - idleMs) / 60000),
    idleMins: Math.floor(idleMs / 60000),
  };
}

/**
 * Determines which admin sidebar tabs should remain visible for the current user.
 * Superadmin sees all tabs; student-helpers only see non-system tabs in their lane.
 */
export function isAdminTabAllowedForHelper(
  tabId: string,
  role: unknown,
  explicitAllowedTabs?: ReadonlyArray<string> | null,
): boolean {
  const cleanTab = normalizeIdKey(tabId);
  const cleanRole = normalizeIdKey(role);
  if (cleanRole === 'superadmin') return true;
  if (OWNER_ONLY_ADMIN_TABS.has(cleanTab)) return false;
  if (Array.isArray(explicitAllowedTabs) && explicitAllowedTabs.length > 0) {
    const allowed = new Set(explicitAllowedTabs.map(normalizeIdKey).filter(Boolean));
    return allowed.has(cleanTab);
  }
  return true;
}

/**
 * Formats a concise, calm quiet-window notice for students during zero-duty days/hours.
 */
export function evaluateOfficeQuietWindow(cfg: {
  enabled?: boolean;
  nextReplyText?: string;
}): { active: boolean; message: string } {
  if (!cfg?.enabled) return { active: false, message: '' };
  const next = String(cfg.nextReplyText || '').trim();
  const message = next
    ? `Online office is currently in quiet mode. Approvals, ticket replies & book dispatch resume: ${next}.`
    : 'Online office is currently in quiet mode. Approvals, ticket replies & book dispatch resume in the next working session.';
  return { active: true, message };
}

/**
 * Reusable burst checklist for heavy-duty exam / batch-launch days.
 */
export function buildDefaultSessionChecklist(
  savedDoneIds: ReadonlyArray<string> = [],
): SessionChecklistItem[] {
  const doneSet = new Set((savedDoneIds || []).map((x) => String(x || '').trim()));
  const base: Array<{ id: string; label: string; targetTab: string }> = [
    { id: 'upload-passage', label: 'Upload today’s dictation / CBT material', targetTab: 'content' },
    { id: 'clear-utrs', label: 'Verify pending fee UTR receipts', targetTab: 'fees' },
    { id: 'pack-books', label: 'Confirm book orders & print A4 courier labels', targetTab: 'books' },
    { id: 'reply-tickets', label: 'Reply to open Help Desk tickets', targetTab: 'feedback-admin' },
    { id: 'outline-doubts', label: 'Clear pending shorthand outline doubts', targetTab: 'outline-replies' },
  ];
  return base.map((item) => ({
    ...item,
    done: doneSet.has(item.id),
  }));
}

/**
 * Builds compact phone-friendly approval queue cards for pending fee UTRs & book orders.
 */
export function buildMobileApprovalCardItems(params: {
  feeRows?: ReadonlyArray<Record<string, unknown>>;
  bookOrders?: ReadonlyArray<Record<string, unknown>>;
  callerId?: unknown;
  callerRole?: unknown;
  staffUserIds?: ReadonlySet<string>;
  nowMs?: number;
}): MobileApprovalCardItem[] {
  const nowMs = params.nowMs ?? Date.now();
  const staffIds = params.staffUserIds || new Set<string>();
  const out: MobileApprovalCardItem[] = [];

  for (const r of params.feeRows || []) {
    const st = String(r.status || r.Status || '').toLowerCase().trim();
    if (st && st !== 'pending' && st !== 'submitted' && st !== 'under review') continue;
    const id = String(r.receiptNo || r.ReceiptNo || r.id || '').trim();
    if (!id) continue;
    const uid = String(r.userId || r.UserID || '').trim();
    const ts = new Date(String(r.createdAt || r.CreatedAt || r.submittedAt || r.date || '')).getTime();
    const ageHours = Number.isFinite(ts) ? Math.max(0, Math.floor((nowMs - ts) / 3600000)) : 0;
    const proofCandidate = String(r.proofUrl || r.ProofUrl || r.screenshotUrl || r.receiptUrl || '').trim();
    out.push({
      id,
      kind: 'fee',
      studentName: String(r.studentName || r.userName || r.Name || 'Student').trim(),
      userId: uid,
      batch: String(r.batch || r.Batch || r.feeType || 'Batch Fee').trim(),
      amountInr: Math.max(0, Number(r.amount ?? r.Amount ?? 0) || 0),
      utr: String(r.utr || r.UTR || r.paymentRef || r.PaymentRef || '').trim(),
      proofUrl: isSafeHttpsUrl(proofCandidate) ? proofCandidate : '',
      ageHours,
      risk: evaluatePeerApprovalRisk({
        callerId: params.callerId,
        callerRole: params.callerRole,
        targetOwnerId: uid,
        targetOwnerRole: staffIds.has(normalizeIdKey(uid)) ? 'admin' : 'user',
        itemLabel: 'fee payment',
      }),
    });
  }

  for (const o of params.bookOrders || []) {
    const st = String(o.status || o.Status || '').toUpperCase().trim();
    if (st !== 'PENDING') continue;
    const id = String(o.orderId || o.OrderID || '').trim();
    if (!id) continue;
    const uid = String(o.userId || o.UserID || '').trim();
    const ts = new Date(String(o.createdAt || o.CreatedAt || '')).getTime();
    const ageHours = Number.isFinite(ts) ? Math.max(0, Math.floor((nowMs - ts) / 3600000)) : 0;
    const proofCandidate = String(o.proofUrl || o.ProofUrl || o.paymentProofUrl || '').trim();
    out.push({
      id,
      kind: 'book',
      studentName: String(o.shippingName || o.userName || o.Name || 'Student').trim(),
      userId: uid,
      batch: String(o.bookTitle || o.BookTitle || 'Book Order').trim(),
      amountInr: Math.max(0, Number(o.amountPaid ?? o.amount ?? o.AmountPaid ?? 0) || 0),
      utr: String(o.paymentRef || o.PaymentRef || o.utr || '').trim(),
      proofUrl: isSafeHttpsUrl(proofCandidate) ? proofCandidate : '',
      ageHours,
      risk: evaluatePeerApprovalRisk({
        callerId: params.callerId,
        callerRole: params.callerRole,
        targetOwnerId: uid,
        targetOwnerRole: staffIds.has(normalizeIdKey(uid)) ? 'admin' : 'user',
        itemLabel: 'book order',
      }),
    });
  }

  return out.sort((a, b) => b.ageHours - a.ageHours);
}

/**
 * Generates an owner-facing alert message when a non-owner helper runs a sensitive bulk export or deletion.
 */
export function buildBulkActionOwnerAlert(event: {
  actorName?: string;
  actorRole?: string;
  kind: 'csv_export' | 'bulk_delete';
  count?: number;
  label?: string;
}): { shouldAlert: boolean; message: string } {
  const role = normalizeIdKey(event.actorRole);
  if (role === 'superadmin') return { shouldAlert: false, message: '' };
  const actor = String(event.actorName || 'Helper').trim();
  const count = Math.max(0, Math.floor(Number(event.count || 0) || 0));
  if (event.kind === 'csv_export') {
    return {
      shouldAlert: true,
      message: `Security Alert: Helper "${actor}" exported ${count || 'loaded'} ${event.label || 'student CSV'} records.`,
    };
  }
  if (event.kind === 'bulk_delete' && count > 3) {
    return {
      shouldAlert: true,
      message: `Security Alert: Helper "${actor}" deleted ${count} ${event.label || 'items'} in one action.`,
    };
  }
  return { shouldAlert: false, message: '' };
}

/* --------------------------------------------------------------------------
 * Remaining 12 Zero-Cost One-Room Office Helpers
 * -------------------------------------------------------------------------- */

export interface TwoPersonNotice {
  requiresOwnerConfirm: boolean;
  reason: string;
}

export function computeTwoPersonApprovalNotice(params: {
  callerRole?: unknown;
  targetIsStaff?: boolean;
  kind: 'fee' | 'book' | 'refund';
  amountInr?: number;
}): TwoPersonNotice {
  const role = normalizeIdKey(params.callerRole);
  if (role === 'superadmin') return { requiresOwnerConfirm: false, reason: '' };
  const amt = Math.max(0, Number(params.amountInr || 0) || 0);
  if (params.targetIsStaff) {
    return {
      requiresOwnerConfirm: true,
      reason: 'Target belongs to a student-helper account — Owner double-check required.',
    };
  }
  if (params.kind === 'refund' && amt >= 500) {
    return {
      requiresOwnerConfirm: true,
      reason: `High-value refund (₹${amt}) — Owner confirmation recommended.`,
    };
  }
  return { requiresOwnerConfirm: false, reason: '' };
}

export interface NeedsPublishDraftItem {
  id: string;
  title: string;
  category: string;
  uploadedBy: string;
  updatedAt: string;
}

export function computeNeedsPublishQueue(
  materials: ReadonlyArray<Record<string, unknown>>,
): NeedsPublishDraftItem[] {
  const out: NeedsPublishDraftItem[] = [];
  for (const m of materials || []) {
    const st = String(m.status || m.Status || '').toLowerCase().trim();
    const pubAt = String(m.publishAt || m.PublishAt || '').trim();
    const isDraft =
      st === 'draft' ||
      st === 'needs_review' ||
      st === 'pending_publish' ||
      pubAt.startsWith('2099-');
    if (!isDraft) continue;
    const id = String(m.id || m.ID || m.materialId || m.MaterialID || '').trim();
    if (!id) continue;
    out.push({
      id,
      title: String(m.title || m.Title || 'Untitled Draft').trim(),
      category: String(m.category || m.type || m.Category || m.Type || 'Material').trim(),
      uploadedBy: String(m.uploadedBy || m.createdBy || m.author || 'Helper').trim(),
      updatedAt: String(m.updatedAt || m.createdAt || m.UploadedAt || '').slice(0, 10),
    });
  }
  return out;
}

export function evaluateExceptionAlert(params: {
  duplicateUtr?: boolean;
  bulkDeleteCount?: number;
  csvExportCount?: number;
  totalPendingQueue?: number;
  peerHelperApproval?: boolean;
}): { shouldPingOwner: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (params.duplicateUtr) reasons.push('Duplicate UTR attempt detected');
  if ((params.bulkDeleteCount || 0) > 3) reasons.push(`Bulk delete (${params.bulkDeleteCount} items)`);
  if ((params.csvExportCount || 0) > 0) reasons.push(`Helper CSV export (${params.csvExportCount} rows)`);
  if ((params.totalPendingQueue || 0) > 10) reasons.push(`Pending queue backlog (${params.totalPendingQueue} items)`);
  if (params.peerHelperApproval) reasons.push('Peer-helper payment/order approval');
  return { shouldPingOwner: reasons.length > 0, reasons };
}

export interface LowStockBookSummary {
  bookId: string;
  title: string;
  stockQty: number;
  status: 'out' | 'low' | 'ok';
}

export function evaluateLowStockBooks(
  books: ReadonlyArray<Record<string, unknown>>,
  lowThreshold = 5,
): LowStockBookSummary[] {
  const out: LowStockBookSummary[] = [];
  const thresh = Math.max(1, Math.floor(lowThreshold));
  for (const b of books || []) {
    const fmt = String(b.formatType || b.FormatType || b.format || 'physical').toLowerCase();
    if (fmt === 'virtual' || fmt === 'ebook') continue;
    const rawQty = b.stockQty ?? b.StockQty;
    if (rawQty === undefined || rawQty === null || rawQty === '') continue;
    const stockQty = Math.max(0, Math.floor(Number(rawQty) || 0));
    const status = stockQty === 0 ? 'out' : stockQty <= thresh ? 'low' : 'ok';
    if (status === 'ok') continue;
    out.push({
      bookId: String(b.bookId || b.BookID || b.id || '').trim(),
      title: String(b.title || b.Title || 'Printed Book').trim(),
      stockQty,
      status,
    });
  }
  return out.sort((a, b) => a.stockQty - b.stockQty);
}

export interface PackingBenchOrderRow {
  orderId: string;
  studentName: string;
  bookTitle: string;
  pincode: string;
  awb: string;
  courier: string;
  proofUrl: string;
  readyToShip: boolean;
}

export function buildPackingBenchRows(
  bookOrders: ReadonlyArray<Record<string, unknown>>,
): PackingBenchOrderRow[] {
  const rows: PackingBenchOrderRow[] = [];
  for (const o of bookOrders || []) {
    const st = String(o.status || o.Status || '').toUpperCase().trim();
    if (st !== 'APPROVED' && st !== 'PACKED') continue;
    const fmt = String(o.formatChosen || o.formatType || 'physical').toLowerCase();
    if (fmt === 'virtual' || fmt === 'ebook') continue;
    const orderId = String(o.orderId || o.OrderID || '').trim();
    if (!orderId) continue;
    const awbRaw = String(o.trackingNumber || o.TrackingNumber || '').trim();
    const awb = awbRaw === '-' ? '' : awbRaw;
    const courierRaw = String(o.courierPartner || o.CourierPartner || o.courierName || '').trim();
    const courier = courierRaw === '-' ? '' : courierRaw;
    const proofRaw = String(o.dispatchProofUrl || o.proofUrl || '').trim();
    rows.push({
      orderId,
      studentName: String(o.shippingName || o.userName || 'Student').trim(),
      bookTitle: String(o.bookTitle || o.BookTitle || 'Printed Book').trim(),
      pincode: String(o.pincode || o.Pincode || '').trim(),
      awb,
      courier,
      proofUrl: isSafeHttpsUrl(proofRaw) ? proofRaw : '',
      readyToShip: Boolean(awb && courier),
    });
  }
  return rows;
}

export function evaluateHelperExpiryNotice(
  expiryYmd: unknown,
  nowMs = Date.now(),
  warnDays = 5,
): { showBanner: boolean; daysLeft: number; message: string } {
  const raw = String(expiryYmd || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return { showBanner: false, daysLeft: 999, message: '' };
  }
  const endMs = new Date(`${raw}T23:59:59Z`).getTime();
  if (!Number.isFinite(endMs)) return { showBanner: false, daysLeft: 999, message: '' };
  const daysLeft = Math.ceil((endMs - nowMs) / 86400000);
  if (daysLeft > warnDays) return { showBanner: false, daysLeft, message: '' };
  if (daysLeft < 0) {
    return {
      showBanner: true,
      daysLeft,
      message: 'Your temporary helper term has ended — your account will return to normal Student view.',
    };
  }
  return {
    showBanner: true,
    daysLeft,
    message: `Helper access ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'} (${raw}). Your test history & rankings stay safe.`,
  };
}

export function computeQuietDayAutoSuggestion(
  dailyZeroCounts: ReadonlyArray<string>,
  quietModeAlreadyOn: boolean,
): { suggest: boolean; message: string } {
  if (quietModeAlreadyOn) return { suggest: false, message: '' };
  const uniqueDays = new Set((dailyZeroCounts || []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)));
  if (uniqueDays.size >= 2) {
    return {
      suggest: true,
      message: 'Queue has been empty for 2+ days — consider enabling Quiet Window during exam study weeks.',
    };
  }
  return { suggest: false, message: '' };
}

export const HELPER_PRIVACY_RULES: ReadonlyArray<string> = [
  'Never share, screenshot, or forward student mobile numbers, emails, or addresses.',
  'Never approve, refund, or extend your own fee payment, book order, or batch validity.',
  'Never preview or leak upcoming Live Tests marked Blind Until End.',
  'Save new high-stakes materials as Draft so the Owner can do a quick final check.',
  'Log out or return to Student Dashboard on shared/public devices.',
];

export function buildCompactTrackHashUrl(
  baseUrl: string,
  orderId: string,
  sig: string,
): string {
  const cleanBase = String(baseUrl || '').trim().replace(/[?#].*$/, '');
  const oid = encodeURIComponent(String(orderId || '').trim().toUpperCase());
  const tok = encodeURIComponent(String(sig || '').trim());
  return `${cleanBase}#track=${oid}&sig=${tok}`;
}

export function scrubBlindLiveTestOverridesClient<T extends Record<string, unknown>>(
  test: T,
  viewerRole: unknown,
  nowMs = Date.now(),
): T {
  const check = isLiveTestBlindForHelper(test, viewerRole, nowMs);
  if (!check.blind) return test;
  const sensitiveKeys = new Set(['passageText', 'referenceText', 'masterText', 'pitmanImageUrl', 'questionsJson', 'cbtQuestions', 'questions']);
  const copy = { ...test } as Record<string, unknown>;
  if (copy.customOverrides && typeof copy.customOverrides === 'object') {
    const cleanOv: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(copy.customOverrides as Record<string, unknown>)) {
      if (!sensitiveKeys.has(k)) cleanOv[k] = v;
    }
    copy.customOverrides = Object.keys(cleanOv).length > 0 ? cleanOv : null;
  }
  return copy as T;
}
