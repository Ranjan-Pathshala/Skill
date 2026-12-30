/**
 * RP Skill | Ranjan Pathshala — Online-Only One-Room Office & Student-Helper UI
 *
 * Mounts:
 *  - #rp-my-duty-today-card (live bursty queue, quiet-day "go study" card, checklist, mobile queue & quiet-window toggle)
 *  - #rp-staff-output-ledger-card (fair action-count output ledger replacing shift clocks)
 *  - Clean sidebar filtering (hides owner-only system tabs from student-helpers)
 *  - 2-hour idle auto-return to Student Dashboard for elevated student-helpers
 *  - Student-facing Quiet / Next Reply Window banner on Help Desk & Book Store
 */

import {
  computeMyDutyQueueCounts,
  computeStaffOutputLedger,
  isLiveTestBlindForHelper,
  evaluateStaffModeSession,
  isAdminTabAllowedForHelper,
  evaluateOfficeQuietWindow,
  buildDefaultSessionChecklist,
  buildMobileApprovalCardItems,
  buildBulkActionOwnerAlert,
  computeTwoPersonApprovalNotice,
  computeNeedsPublishQueue,
  evaluateExceptionAlert,
  evaluateLowStockBooks,
  buildPackingBenchRows,
  evaluateHelperExpiryNotice,
  computeQuietDayAutoSuggestion,
  HELPER_PRIVACY_RULES,
  buildCompactTrackHashUrl,
  scrubBlindLiveTestOverridesClient,
  normalizeIdKey,
  type MobileApprovalCardItem,
} from '../utils/onlineOfficeOps.ts';
import { escapeHtmlAttr as esc } from '../utils/htmlSafe.ts';

interface AnyWin {
  portalState?: {
    currentUser?: Record<string, unknown> | null;
    adminData?: Record<string, unknown> | null;
    dispatchPauseNotice?: { enabled?: boolean; active?: boolean; nextReplyText?: string; message?: string } | null;
  };
  apiCall?: (action: string, payload?: Record<string, unknown>, requireAuth?: boolean) => Promise<Record<string, unknown>>;
  navigateTo?: (tab: string, updateHash?: boolean, smooth?: boolean) => void;
  switchAdminTab?: (tab: string, btn?: HTMLElement | null) => void;
  showToast?: (msg: string, type?: string) => void;
  loadAdminData?: (force?: boolean, opts?: Record<string, unknown>) => Promise<unknown>;
  rpSyncOnlineOfficeOps?: () => void;
  rpOpenMobileApprovalQueue?: () => void;
  rpOpenDraftsPublishQueue?: () => void;
  rpOpenPackingBench?: () => void;
  rpBuildSignedTrackUrl?: (orderId: string, sig: string) => string;
  rpNotifyOwnerSensitiveAction?: (kind: 'csv_export' | 'bulk_delete', count: number, label?: string) => void;
  rpIsLiveTestBlindForCurrentUser?: (test: Record<string, unknown>) => boolean;
  rpScrubBlindLiveTestForCurrentUser?: <T extends Record<string, unknown>>(test: T) => T;
  rpEvaluateExceptionAlert?: typeof evaluateExceptionAlert;
  __rpOnlineOfficeInit?: boolean;
}

const CHECKLIST_KEY = 'rp_session_duty_checklist_v1';
const QUIET_NOTICE_KEY = 'rp_office_quiet_window_v1';
const STAFF_LAST_ACTIVE_KEY = 'rp_staff_mode_last_active_v1';
const HELPER_RULES_KEY = 'rp_helper_rules_agreed_v1';
const ZERO_DUTY_DAYS_KEY = 'rp_zero_duty_days_v1';

let checklistOpen = false;
let initialized = false;
let idleTimerId = 0;
let helperRulesPromptedThisLoad = false;

function getWin(): AnyWin {
  return window as unknown as AnyWin;
}

function getCurrentUser(): Record<string, unknown> | null {
  return getWin().portalState?.currentUser || null;
}

function getRole(user: Record<string, unknown> | null): string {
  return normalizeIdKey(user?.role || user?.Role || 'guest');
}

function getUserId(user: Record<string, unknown> | null): string {
  return String(user?.userId || user?.UserID || user?.id || '').trim();
}

function isStaffUser(user: Record<string, unknown> | null): boolean {
  const r = getRole(user);
  return r === 'admin' || r === 'superadmin';
}

function toast(msg: string, type = 'info'): void {
  const w = getWin();
  if (typeof w.showToast === 'function') w.showToast(msg, type);
}

function readChecklistDone(): string[] {
  try {
    const raw = window.localStorage.getItem(CHECKLIST_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function saveChecklistDone(ids: string[]): void {
  try {
    window.localStorage.setItem(CHECKLIST_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota errors
  }
}

function readQuietWindow(): { enabled: boolean; nextReplyText: string } {
  const remote = getWin().portalState?.dispatchPauseNotice;
  if (remote && typeof remote === 'object' && (remote.enabled || remote.active)) {
    return {
      enabled: true,
      nextReplyText: String(remote.nextReplyText || remote.message || '').trim(),
    };
  }
  try {
    const raw = window.localStorage.getItem(QUIET_NOTICE_KEY);
    if (!raw) return { enabled: false, nextReplyText: '' };
    const parsed = JSON.parse(raw) as { enabled?: boolean; nextReplyText?: string };
    return { enabled: Boolean(parsed?.enabled), nextReplyText: String(parsed?.nextReplyText || '').trim() };
  } catch {
    return { enabled: false, nextReplyText: '' };
  }
}

function saveQuietWindowLocal(cfg: { enabled: boolean; nextReplyText: string }): void {
  try {
    window.localStorage.setItem(QUIET_NOTICE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore
  }
}

function touchStaffActivity(): void {
  const user = getCurrentUser();
  if (!user || getRole(user) !== 'admin') return;
  try {
    window.localStorage.setItem(STAFF_LAST_ACTIVE_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

function getStaffSessionStatus(): { expired: boolean; remainingMins: number } {
  const user = getCurrentUser();
  if (!user || getRole(user) !== 'admin') return { expired: false, remainingMins: 120 };
  let last = 0;
  try {
    last = Number(window.localStorage.getItem(STAFF_LAST_ACTIVE_KEY) || 0) || 0;
  } catch {
    last = 0;
  }
  if (!last) {
    touchStaffActivity();
    return { expired: false, remainingMins: 120 };
  }
  return evaluateStaffModeSession(last, Date.now());
}

function collectQueueData(): {
  pendingFees: number;
  pendingOrders: number;
  pendingCopies: number;
  openTickets: number;
  pendingOutlines: number;
  draftUploads: number;
  feeRows: Record<string, unknown>[];
  bookOrders: Record<string, unknown>[];
  books: Record<string, unknown>[];
  materials: Record<string, unknown>[];
  auditLogs: Record<string, unknown>[];
  staffIds: Set<string>;
} {
  const ad = getWin().portalState?.adminData || {};
  const feeRows = Array.isArray(ad.feeLedger) ? (ad.feeLedger as Record<string, unknown>[]) : (Array.isArray(ad.fees) ? (ad.fees as Record<string, unknown>[]) : []);
  const bookOrders = Array.isArray(ad.bookOrders) ? (ad.bookOrders as Record<string, unknown>[]) : [];
  const books = Array.isArray(ad.books) ? (ad.books as Record<string, unknown>[]) : [];
  const pads = Array.isArray(ad.shorthandPads) ? (ad.shorthandPads as Record<string, unknown>[]) : [];
  const feedback = Array.isArray(ad.feedback) ? (ad.feedback as Record<string, unknown>[]) : (Array.isArray(ad.feedbackList) ? (ad.feedbackList as Record<string, unknown>[]) : []);
  const outlines = Array.isArray(ad.outlineRequests) ? (ad.outlineRequests as Record<string, unknown>[]) : [];
  const mats = Array.isArray(ad.materials) ? (ad.materials as Record<string, unknown>[]) : [];
  const auditLogs = Array.isArray(ad.activityLogs) ? (ad.activityLogs as Record<string, unknown>[]) : (Array.isArray(ad.logs) ? (ad.logs as Record<string, unknown>[]) : []);
  const users = Array.isArray(ad.users) ? (ad.users as Record<string, unknown>[]) : [];

  const staffIds = new Set<string>();
  for (const u of users) {
    const r = normalizeIdKey(u.role || u.Role);
    if (r === 'admin' || r === 'superadmin') {
      const uid = normalizeIdKey(u.userId || u.UserID || u.id);
      if (uid) staffIds.add(uid);
    }
  }

  const pendingFees = feeRows.filter((r) => {
    const s = String(r.status || r.Status || '').toLowerCase().trim();
    return s === 'pending' || s === 'submitted' || s === 'under review';
  }).length;
  const pendingOrders = bookOrders.filter((o) => String(o.status || o.Status || '').toUpperCase().trim() === 'PENDING').length;
  const pendingCopies = pads.filter((p) => {
    const s = String(p.status || p.Status || '').toLowerCase().trim();
    return !s || s === 'pending' || s === 'submitted';
  }).length;
  const openTickets = feedback.filter((f) => {
    const s = String(f.status || f.Status || '').toLowerCase().trim();
    return !s || s === 'open' || s === 'pending';
  }).length;
  const pendingOutlines = outlines.filter((o) => {
    const s = String(o.status || o.Status || '').toLowerCase().trim();
    return !s || s === 'open' || s === 'pending';
  }).length;
  const draftUploads = computeNeedsPublishQueue(mats).length;

  return {
    pendingFees,
    pendingOrders,
    pendingCopies,
    openTickets,
    pendingOutlines,
    draftUploads,
    feeRows,
    bookOrders,
    books,
    materials: mats,
    auditLogs,
    staffIds,
  };
}

function applyHelperSidebarFiltering(): void {
  const user = getCurrentUser();
  if (!user || !isStaffUser(user)) return;
  const role = getRole(user);
  const rawPerms = user.adminPermissions;
  const explicit = Array.isArray(rawPerms)
    ? rawPerms.map(String)
    : typeof rawPerms === 'string' && rawPerms.trim() && rawPerms.trim() !== '-' && rawPerms.trim().toLowerCase() !== 'all'
      ? rawPerms.split(',').map((s) => s.trim()).filter(Boolean)
      : null;

  let visibleCount = 0;
  document.querySelectorAll<HTMLButtonElement>('#admin-main-subtabs-track [data-admin-subtab]').forEach((btn) => {
    const tabId = btn.getAttribute('data-admin-subtab') || '';
    const allowed = isAdminTabAllowedForHelper(tabId, role, explicit);
    btn.style.display = allowed ? '' : 'none';
    if (allowed) visibleCount += 1;
  });

  document.querySelectorAll<HTMLElement>('#admin-main-subtabs-track .rp-admin-nav-group').forEach((grp) => {
    const hasVisible = Array.from(grp.querySelectorAll<HTMLElement>('[data-admin-subtab]')).some(
      (b) => b.style.display !== 'none',
    );
    grp.style.display = hasVisible ? '' : 'none';
  });

  const countEl = document.getElementById('admin-main-subtab-count');
  if (countEl && visibleCount > 0) countEl.textContent = `${visibleCount} Tools`;
}

function closeSimpleModal(id: string): void {
  const el = document.getElementById(id);
  if (el) el.remove();
}

function openMobileApprovalQueueModal(): void {
  closeSimpleModal('rp-mobile-approve-modal');
  const user = getCurrentUser();
  if (!user || !isStaffUser(user)) return;
  const data = collectQueueData();
  const items = buildMobileApprovalCardItems({
    feeRows: data.feeRows,
    bookOrders: data.bookOrders,
    callerId: getUserId(user),
    callerRole: getRole(user),
    staffUserIds: data.staffIds,
  });

  const backdrop = document.createElement('div');
  backdrop.id = 'rp-mobile-approve-modal';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Quick Approval Queue');

  const bodyHtml = items.length === 0
    ? `<div class="rp-duty-empty"><strong>Queue is empty!</strong><p>No pending fee UTRs or book orders right now — you're free to study.</p></div>`
    : items.map((item: MobileApprovalCardItem) => {
        const riskClass = item.risk.level === 'self_blocked' ? 'is-blocked' : item.risk.level === 'peer_helper' ? 'is-peer' : '';
        const twoPerson = computeTwoPersonApprovalNotice({
          callerRole: getRole(user),
          targetIsStaff: data.staffIds.has(normalizeIdKey(item.userId)),
          kind: item.kind,
          amountInr: item.amountInr,
        });
        return `<article class="rp-mapprove-card ${riskClass}" data-ma-id="${esc(item.id)}" data-ma-kind="${esc(item.kind)}">
          <div class="rp-ma-top">
            <div>
              <strong>${esc(item.studentName)}</strong>
              <span class="rp-ma-sub">${item.kind === 'fee' ? 'Fee UTR' : 'Book Order'} · ${esc(item.batch)}</span>
            </div>
            <div class="rp-ma-amt mono-num">₹${item.amountInr}</div>
          </div>
          <div class="rp-ma-meta mono-num">
            <span>UTR: <strong>${esc(item.utr || '—')}</strong></span>
            <span>Age: ${item.ageHours}h</span>
            ${item.proofUrl ? `<a href="${esc(item.proofUrl)}" target="_blank" rel="noopener noreferrer">View Proof ↗</a>` : `<span>No proof link</span>`}
          </div>
          ${item.risk.badge ? `<div class="rp-ma-risk">${esc(item.risk.badge)}: ${esc(item.risk.message)}</div>` : ''}
          ${twoPerson.requiresOwnerConfirm && !item.risk.blocked ? `<div class="rp-ma-risk">Two-Person Check: ${esc(twoPerson.reason)}</div>` : ''}
          <div class="rp-ma-actions">
            <button type="button" class="btn btn-primary btn-sm" data-ma-act="approve" ${item.risk.blocked ? 'disabled' : ''}>Approve</button>
            <button type="button" class="btn btn-secondary btn-sm" data-ma-act="reject" ${item.risk.blocked ? 'disabled' : ''}>Reject (UTR Mismatch)</button>
          </div>
        </article>`;
      }).join('');

  backdrop.innerHTML = `<div class="rp-cmd-dialog rp-mapprove-dialog">
    <div class="rp-shortcuts-head">
      <h3><i class="fa-solid fa-mobile-screen-button" aria-hidden="true"></i> Quick Approval Queue (${items.length})</h3>
      <button type="button" class="rp-cmd-close-btn" data-ma-close="1" aria-label="Close approval queue">&times;</button>
    </div>
    <div class="rp-mapprove-body">${bodyHtml}</div>
  </div>`;

  const onEsc = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
    }
  };
  document.addEventListener('keydown', onEsc);

  backdrop.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-ma-close]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      return;
    }
    const btn = t?.closest<HTMLButtonElement>('[data-ma-act]');
    if (!btn || btn.disabled) return;
    const card = btn.closest<HTMLElement>('[data-ma-id]');
    if (!card) return;
    const id = card.getAttribute('data-ma-id') || '';
    const kind = card.getAttribute('data-ma-kind') || 'fee';
    const act = btn.getAttribute('data-ma-act') || 'approve';
    const api = getWin().apiCall;
    if (typeof api !== 'function') return;

    btn.disabled = true;
    try {
      let res: Record<string, unknown>;
      if (kind === 'fee') {
        res = await api('verifyFeePayment', {
          receiptNo: id,
          decision: act === 'approve' ? 'approve' : 'reject',
          remarks: act === 'reject' ? 'UTR mismatch / unclear proof — please resubmit' : 'Verified via Quick Queue',
        }, true);
      } else {
        res = await api('updateBookOrderStatus', {
          orderId: id,
          status: act === 'approve' ? 'APPROVED' : 'REJECTED',
          adminNote: act === 'reject' ? 'UTR mismatch / unclear proof — please contact Help Desk' : 'Approved via Quick Queue',
        }, true);
      }
      if (res?.success) {
        toast(`${kind === 'fee' ? 'Fee receipt' : 'Book order'} ${id} ${act === 'approve' ? 'approved' : 'rejected'}.`, 'success');
        card.remove();
        touchStaffActivity();
        await getWin().loadAdminData?.(true, { forceFresh: true });
        renderMyDutyTodayCard();
      } else {
        btn.disabled = false;
        toast(String(res?.message || 'Action could not be completed.'), 'error');
      }
    } catch {
      btn.disabled = false;
      toast('Network error while updating approval queue.', 'error');
    }
  });

  document.body.appendChild(backdrop);
}

function openQuietWindowModal(): void {
  closeSimpleModal('rp-quiet-window-modal');
  const cur = readQuietWindow();
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-quiet-window-modal';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Office Quiet Window Settings');

  backdrop.innerHTML = `<div class="rp-cmd-dialog rp-quiet-dialog">
    <div class="rp-shortcuts-head">
      <h3><i class="fa-regular fa-moon" aria-hidden="true"></i> Quiet / Next Reply Window</h3>
      <button type="button" class="rp-cmd-close-btn" data-qw-close="1" aria-label="Close quiet window modal">&times;</button>
    </div>
    <div class="rp-mapprove-body">
      <p class="rp-qw-note">Show a calm notice on Help Desk &amp; Book Store during zero-duty hours so students know when approvals and dispatch resume.</p>
      <label class="rp-qw-toggle">
        <input type="checkbox" id="rp-qw-enabled" ${cur.enabled ? 'checked' : ''} />
        <span>Enable Quiet Mode notice for students</span>
      </label>
      <label class="rp-qw-field">
        <span>Next reply / dispatch time (e.g. Tomorrow 10:00 AM IST)</span>
        <input type="text" id="rp-qw-next" class="form-control" value="${esc(cur.nextReplyText)}" placeholder="Tomorrow 10:00 AM IST" maxlength="120" />
      </label>
      <div class="rp-ma-actions">
        <button type="button" class="btn btn-primary btn-sm" id="rp-qw-save">Save Notice</button>
        <button type="button" class="btn btn-secondary btn-sm" data-qw-close="1">Cancel</button>
      </div>
    </div>
  </div>`;

  const onEsc = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
    }
  };
  document.addEventListener('keydown', onEsc);

  backdrop.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-qw-close]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      return;
    }
    if (t?.closest('#rp-qw-save')) {
      const enabled = Boolean((backdrop.querySelector('#rp-qw-enabled') as HTMLInputElement | null)?.checked);
      const nextReplyText = String((backdrop.querySelector('#rp-qw-next') as HTMLInputElement | null)?.value || '').trim();
      saveQuietWindowLocal({ enabled, nextReplyText });
      const w = getWin();
      if (w.portalState) {
        w.portalState.dispatchPauseNotice = { enabled, active: enabled, nextReplyText };
      }
      if (typeof w.apiCall === 'function') {
        try {
          await w.apiCall('saveDispatchPauseNotice', {
            enabled,
            active: enabled,
            message: enabled ? evaluateOfficeQuietWindow({ enabled, nextReplyText }).message : '',
            nextReplyText,
          }, true);
        } catch {
          // local state already saved
        }
      }
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      renderMyDutyTodayCard();
      syncStudentQuietWindowBanner();
      toast(enabled ? 'Quiet Mode notice enabled for students.' : 'Quiet Mode notice turned off.', 'success');
    }
  });

  document.body.appendChild(backdrop);
}

function recordZeroDutyDay(isZero: boolean): string[] {
  const today = new Date().toISOString().slice(0, 10);
  let days: string[] = [];
  try {
    const raw = window.localStorage.getItem(ZERO_DUTY_DAYS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    days = Array.isArray(parsed) ? parsed.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d))) : [];
  } catch {
    days = [];
  }
  if (isZero && !days.includes(today)) {
    days = [...days.slice(-6), today];
    try {
      window.localStorage.setItem(ZERO_DUTY_DAYS_KEY, JSON.stringify(days));
    } catch {
      // ignore
    }
  }
  return days;
}

function openDraftsPublishQueueModal(): void {
  closeSimpleModal('rp-drafts-publish-modal');
  const user = getCurrentUser();
  if (!user || getRole(user) !== 'superadmin') {
    toast('Only the Owner can publish helper drafts.', 'warning');
    return;
  }
  const drafts = computeNeedsPublishQueue(collectQueueData().materials);
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-drafts-publish-modal';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Drafts to Publish');

  const bodyHtml = drafts.length === 0
    ? `<div class="rp-duty-empty"><strong>All caught up!</strong><p>No helper drafts are waiting for publish right now.</p></div>`
    : drafts.map((d) => `<article class="rp-mapprove-card" data-draft-id="${esc(d.id)}">
        <div class="rp-ma-top">
          <div>
            <strong>${esc(d.title)}</strong>
            <span class="rp-ma-sub">${esc(d.category)} · By ${esc(d.uploadedBy)}${d.updatedAt ? ` · ${esc(d.updatedAt)}` : ''}</span>
          </div>
        </div>
        <div class="rp-ma-actions">
          <button type="button" class="btn btn-primary btn-sm" data-draft-pub="${esc(d.id)}">Publish Now</button>
          <button type="button" class="btn btn-secondary btn-sm" data-draft-open="1">Open Content Tab</button>
        </div>
      </article>`).join('');

  backdrop.innerHTML = `<div class="rp-cmd-dialog rp-mapprove-dialog">
    <div class="rp-shortcuts-head">
      <h3><i class="fa-solid fa-paper-plane" aria-hidden="true"></i> Drafts to Publish (${drafts.length})</h3>
      <button type="button" class="rp-cmd-close-btn" data-dp-close="1" aria-label="Close drafts queue">&times;</button>
    </div>
    <div class="rp-mapprove-body">${bodyHtml}</div>
  </div>`;

  const onEsc = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
    }
  };
  document.addEventListener('keydown', onEsc);

  backdrop.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-dp-close]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      return;
    }
    if (t?.closest('[data-draft-open]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      getWin().switchAdminTab?.('content');
      return;
    }
    const pubBtn = t?.closest<HTMLButtonElement>('[data-draft-pub]');
    if (!pubBtn || pubBtn.disabled) return;
    const id = pubBtn.getAttribute('data-draft-pub') || '';
    const api = getWin().apiCall;
    if (!id || typeof api !== 'function') return;
    pubBtn.disabled = true;
    try {
      const res = await api('updateMaterial', { id, status: 'published', publishAt: '-' }, true);
      if (res?.success) {
        toast(`Published draft ${id}.`, 'success');
        pubBtn.closest('[data-draft-id]')?.remove();
        await getWin().loadAdminData?.(true, { forceFresh: true });
        renderMyDutyTodayCard();
      } else {
        pubBtn.disabled = false;
        toast(String(res?.message || 'Could not publish draft.'), 'error');
      }
    } catch {
      pubBtn.disabled = false;
      toast('Network error while publishing draft.', 'error');
    }
  });

  document.body.appendChild(backdrop);
}

function openPackingBenchModal(): void {
  closeSimpleModal('rp-packing-bench-modal');
  const data = collectQueueData();
  const rows = buildPackingBenchRows(data.bookOrders);
  const lowStock = evaluateLowStockBooks(data.books, 5);

  const backdrop = document.createElement('div');
  backdrop.id = 'rp-packing-bench-modal';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', 'Book Packing Bench');

  const stockHtml = lowStock.length > 0
    ? `<div class="rp-inline-note is-warn"><strong>Low / Out of Stock:</strong> ${lowStock.map((b) => `${esc(b.title)} (${b.stockQty === 0 ? 'Out of Stock · Waitlist' : `${b.stockQty} left`})`).join(' · ')}</div>`
    : '';

  const rowsHtml = rows.length === 0
    ? `<div class="rp-duty-empty"><strong>Packing bench clear!</strong><p>No APPROVED or PACKED printed book orders waiting for dispatch.</p></div>`
    : `<div class="rp-ol-table-wrap"><table class="rp-ol-table mono-num">
        <thead><tr><th>Order</th><th>Student</th><th>Book</th><th>PIN</th><th>Courier / AWB</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.orderId)}</td><td>${esc(r.studentName)}</td><td>${esc(r.bookTitle)}</td><td>${esc(r.pincode || '—')}</td><td>${r.readyToShip ? `${esc(r.courier)}: ${esc(r.awb)}` : 'Needs AWB'}</td></tr>`).join('')}</tbody>
      </table></div>`;

  backdrop.innerHTML = `<div class="rp-cmd-dialog rp-mapprove-dialog">
    <div class="rp-shortcuts-head">
      <h3><i class="fa-solid fa-box-open" aria-hidden="true"></i> Packing Bench (${rows.length})</h3>
      <button type="button" class="rp-cmd-close-btn" data-pb-close="1" aria-label="Close packing bench">&times;</button>
    </div>
    <div class="rp-mapprove-body">
      ${stockHtml}
      ${rowsHtml}
      <label class="rp-qw-field">
        <span>Bulk Paste AWBs (one per line: <code>OrderID,Courier,TrackingNumber</code>)</span>
        <textarea id="rp-pb-bulk" class="form-control" rows="3" placeholder="ORD-101,India Post,EM123456789IN"></textarea>
      </label>
      <div class="rp-ma-actions">
        <button type="button" class="btn btn-primary btn-sm" id="rp-pb-save">Save &amp; Mark Shipped</button>
        <button type="button" class="btn btn-secondary btn-sm" data-pb-books="1">Open Books &amp; A4 Labels</button>
      </div>
    </div>
  </div>`;

  const onEsc = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
    }
  };
  document.addEventListener('keydown', onEsc);

  backdrop.addEventListener('click', async (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t === backdrop || t?.closest('[data-pb-close]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      return;
    }
    if (t?.closest('[data-pb-books]')) {
      document.removeEventListener('keydown', onEsc);
      backdrop.remove();
      getWin().switchAdminTab?.('books');
      return;
    }
    if (t?.closest('#rp-pb-save')) {
      const btn = backdrop.querySelector<HTMLButtonElement>('#rp-pb-save');
      const raw = String((backdrop.querySelector('#rp-pb-bulk') as HTMLTextAreaElement | null)?.value || '').trim();
      const entries = raw.split(/\r?\n/).map((line) => line.split(',').map((s) => s.trim())).filter((p) => p.length >= 3 && p[0] && p[2]).map(([orderId, courierPartner, trackingNumber]) => ({
        orderId,
        courierPartner,
        trackingNumber,
        status: 'SHIPPED',
      }));
      if (entries.length === 0) {
        toast('Paste at least one line: OrderID,Courier,TrackingNumber', 'warning');
        return;
      }
      const api = getWin().apiCall;
      if (typeof api !== 'function') return;
      if (btn) btn.disabled = true;
      try {
        const res = await api('bulkSaveBookOrderTracking', { entries }, true);
        if (res?.success) {
          toast(`Saved tracking for ${entries.length} order(s).`, 'success');
          touchStaffActivity();
          document.removeEventListener('keydown', onEsc);
          backdrop.remove();
          await getWin().loadAdminData?.(true, { forceFresh: true });
          renderMyDutyTodayCard();
        } else {
          if (btn) btn.disabled = false;
          toast(String(res?.message || 'Could not save tracking numbers.'), 'error');
        }
      } catch {
        if (btn) btn.disabled = false;
        toast('Network error while saving bulk tracking.', 'error');
      }
    }
  });

  document.body.appendChild(backdrop);
}

function openHelperPrivacyRulesModal(force = false): void {
  const user = getCurrentUser();
  if (!user || getRole(user) !== 'admin') return;
  try {
    if (!force && window.localStorage.getItem(HELPER_RULES_KEY)) return;
  } catch {
    if (!force) return;
  }
  closeSimpleModal('rp-helper-rules-modal');
  const backdrop = document.createElement('div');
  backdrop.id = 'rp-helper-rules-modal';
  backdrop.className = 'rp-cmd-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', '1-Minute Helper Privacy Rules');

  backdrop.innerHTML = `<div class="rp-cmd-dialog rp-quiet-dialog">
    <div class="rp-shortcuts-head">
      <h3><i class="fa-solid fa-shield-halved" aria-hidden="true"></i> 1-Minute Helper Privacy Rules</h3>
      <button type="button" class="rp-cmd-close-btn" data-hr-close="1" aria-label="Close helper rules">&times;</button>
    </div>
    <div class="rp-mapprove-body">
      <ol class="rp-hr-list">${HELPER_PRIVACY_RULES.map((rule) => `<li>${esc(rule)}</li>`).join('')}</ol>
      <div class="rp-ma-actions">
        <button type="button" class="btn btn-primary btn-sm" id="rp-hr-agree">I Agree &amp; Continue</button>
      </div>
    </div>
  </div>`;

  backdrop.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('#rp-hr-agree')) {
      try {
        window.localStorage.setItem(HELPER_RULES_KEY, new Date().toISOString());
      } catch {
        // ignore
      }
      backdrop.remove();
      toast('Thanks! Helper privacy rules acknowledged.', 'success');
      return;
    }
    if (t === backdrop || t?.closest('[data-hr-close]')) {
      backdrop.remove();
    }
  });

  document.body.appendChild(backdrop);
}

function renderMyDutyTodayCard(): void {
  const main = document.getElementById('rp-admin-workspace-main');
  const strip = document.getElementById('rp-admin-quick-jump-strip');
  if (!main) return;
  const user = getCurrentUser();
  if (!user || !isStaffUser(user)) return;

  let card = document.getElementById('rp-my-duty-today-card');
  if (!card) {
    card = document.createElement('section');
    card.id = 'rp-my-duty-today-card';
    card.className = 'rp-duty-card';
    card.setAttribute('aria-label', 'My Duty Today');
    if (strip?.parentNode === main) {
      strip.insertAdjacentElement('afterend', card);
    } else {
      main.prepend(card);
    }
  }

  const data = collectQueueData();
  const q = computeMyDutyQueueCounts(data);
  const role = getRole(user);
  const isOwner = role === 'superadmin';
  const quiet = readQuietWindow();
  const session = getStaffSessionStatus();
  const checklist = buildDefaultSessionChecklist(readChecklistDone());
  const doneCount = checklist.filter((i) => i.done).length;
  const lowStock = evaluateLowStockBooks(data.books, 5);
  const expiryRaw = user.adminPermExpiresAt || (user.preferences as Record<string, unknown> | undefined)?.adminPermExpiresAt;
  const expiryNotice = !isOwner ? evaluateHelperExpiryNotice(expiryRaw) : { showBanner: false, daysLeft: 999, message: '' };
  const zeroDays = recordZeroDutyDay(q.isQuietDay);
  const quietSuggest = isOwner ? computeQuietDayAutoSuggestion(zeroDays, quiet.enabled) : { suggest: false, message: '' };
  const packingCount = buildPackingBenchRows(data.bookOrders).length;

  card.className = `rp-duty-card is-${q.mode}`;
  card.innerHTML = `
    <div class="rp-duty-head">
      <div class="rp-duty-title-wrap">
        <strong class="rp-duty-title">${esc(q.headline)}</strong>
        <span class="rp-duty-sub">${quiet.enabled ? 'Quiet Mode ON · ' : ''}${!isOwner ? `Staff Mode auto-exits in ${session.remainingMins}m idle` : 'Owner View · Online-Only Office'}</span>
      </div>
      <div class="rp-duty-actions">
        ${q.isQuietDay ? `<button type="button" class="btn btn-primary btn-sm" data-duty-nav="dashboard">Go to Student Study</button>` : `<button type="button" class="btn btn-primary btn-sm" data-duty-act="mobile-queue">Quick Approve (${q.pendingFees + q.pendingOrders})</button>`}
        ${isOwner && q.draftUploads > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-duty-act="drafts-queue">Drafts (${q.draftUploads})</button>` : ''}
        ${packingCount > 0 || lowStock.length > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-duty-act="packing-bench">Packing (${packingCount})</button>` : ''}
        <button type="button" class="btn btn-secondary btn-sm" data-duty-act="checklist">${checklistOpen ? 'Hide' : 'Checklist'} (${doneCount}/${checklist.length})</button>
        ${isOwner ? `<button type="button" class="btn btn-secondary btn-sm" data-duty-act="quiet-window">${quiet.enabled ? 'Quiet: ON' : 'Quiet Window'}</button>` : `<button type="button" class="btn btn-secondary btn-sm" data-duty-act="helper-rules">Rules</button>`}
      </div>
    </div>
    ${expiryNotice.showBanner ? `<div class="rp-inline-note is-warn">${esc(expiryNotice.message)}</div>` : ''}
    ${quietSuggest.suggest ? `<div class="rp-inline-note"><span>${esc(quietSuggest.message)}</span> <button type="button" class="rp-duty-chk-go" data-duty-act="quiet-window">Enable Quiet Window →</button></div>` : ''}
    ${lowStock.length > 0 ? `<div class="rp-inline-note is-warn"><span>Shelf Alert: ${lowStock.slice(0, 3).map((b) => `${esc(b.title)} (${b.stockQty === 0 ? 'Out of Stock · Waitlist' : `${b.stockQty} left`})`).join(' · ')}</span> <button type="button" class="rp-duty-chk-go" data-duty-act="packing-bench">Bench →</button></div>` : ''}
    <div class="rp-duty-metrics mono-num">
      <button type="button" class="rp-duty-stat ${q.pendingFees > 0 ? 'has-work' : ''}" data-duty-tab="fees"><strong>${q.pendingFees}</strong><span>UTRs</span></button>
      <button type="button" class="rp-duty-stat ${q.pendingOrders > 0 ? 'has-work' : ''}" data-duty-tab="books"><strong>${q.pendingOrders}</strong><span>Book Orders</span></button>
      <button type="button" class="rp-duty-stat ${q.pendingCopies > 0 ? 'has-work' : ''}" data-duty-tab="batch-discussion"><strong>${q.pendingCopies}</strong><span>Copies</span></button>
      <button type="button" class="rp-duty-stat ${q.openTickets > 0 ? 'has-work' : ''}" data-duty-tab="feedback-admin"><strong>${q.openTickets}</strong><span>Tickets</span></button>
      <button type="button" class="rp-duty-stat ${q.pendingOutlines > 0 ? 'has-work' : ''}" data-duty-tab="outline-replies"><strong>${q.pendingOutlines}</strong><span>Outlines</span></button>
      <button type="button" class="rp-duty-stat ${q.draftUploads > 0 ? 'has-work' : ''}" ${isOwner ? 'data-duty-act="drafts-queue"' : 'data-duty-tab="content"'}><strong>${q.draftUploads}</strong><span>Drafts</span></button>
    </div>
    ${checklistOpen ? `<div class="rp-duty-checklist">
      ${checklist.map((item) => `<label class="rp-duty-chk-row">
        <input type="checkbox" data-duty-chk="${esc(item.id)}" ${item.done ? 'checked' : ''} />
        <span class="${item.done ? 'is-done' : ''}">${esc(item.label)}</span>
        <button type="button" class="rp-duty-chk-go" data-duty-tab="${esc(item.targetTab)}">Open →</button>
      </label>`).join('')}
      <div class="rp-duty-chk-foot"><button type="button" class="btn btn-secondary btn-sm" data-duty-act="reset-checklist">Reset Session Checklist</button></div>
    </div>` : ''}
  `;

  if (!card.dataset.bound) {
    card.dataset.bound = '1';
    card.addEventListener('click', (ev) => {
      const t = ev.target as HTMLElement | null;
      if (!t) return;
      const tabBtn = t.closest<HTMLElement>('[data-duty-tab]');
      if (tabBtn) {
        touchStaffActivity();
        getWin().switchAdminTab?.(tabBtn.getAttribute('data-duty-tab') || 'content');
        return;
      }
      const navBtn = t.closest<HTMLElement>('[data-duty-nav]');
      if (navBtn) {
        getWin().navigateTo?.(navBtn.getAttribute('data-duty-nav') || 'dashboard', true, true);
        return;
      }
      const actBtn = t.closest<HTMLElement>('[data-duty-act]');
      if (!actBtn) return;
      const act = actBtn.getAttribute('data-duty-act');
      if (act === 'mobile-queue') openMobileApprovalQueueModal();
      else if (act === 'quiet-window') openQuietWindowModal();
      else if (act === 'drafts-queue') openDraftsPublishQueueModal();
      else if (act === 'packing-bench') openPackingBenchModal();
      else if (act === 'helper-rules') openHelperPrivacyRulesModal(true);
      else if (act === 'checklist') {
        checklistOpen = !checklistOpen;
        renderMyDutyTodayCard();
      } else if (act === 'reset-checklist') {
        saveChecklistDone([]);
        renderMyDutyTodayCard();
      }
    });
    card.addEventListener('change', (ev) => {
      const chk = ev.target as HTMLInputElement | null;
      const id = chk?.getAttribute('data-duty-chk');
      if (!chk || !id) return;
      const cur = new Set(readChecklistDone());
      if (chk.checked) cur.add(id);
      else cur.delete(id);
      saveChecklistDone(Array.from(cur));
      renderMyDutyTodayCard();
    });
  }
}

function renderStaffOutputLedgerCard(): void {
  const panel = document.getElementById('admin-staff-shifts-panel');
  if (!panel) return;
  let card = document.getElementById('rp-staff-output-ledger-card');
  if (!card) {
    card = document.createElement('div');
    card.id = 'rp-staff-output-ledger-card';
    card.className = 'rp-output-ledger-card';
    const banner = document.getElementById('staff-shift-active-banner');
    if (banner?.parentNode === panel) banner.insertAdjacentElement('beforebegin', card);
    else panel.prepend(card);
  }
  const monthPrefix = new Date().toISOString().slice(0, 7);
  const rows = computeStaffOutputLedger(collectQueueData().auditLogs, monthPrefix);
  const body = rows.length === 0
    ? `<p class="rp-ol-empty">No helper task actions loaded for ${esc(monthPrefix)} yet — click Refresh to sync logs.</p>`
    : `<div class="rp-ol-table-wrap"><table class="rp-ol-table mono-num">
        <thead><tr><th>Helper</th><th>UTRs</th><th>Books</th><th>Uploads</th><th>Copies</th><th>Tickets</th><th>Total</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.actorName)}</td><td>${r.utrsVerified}</td><td>${r.ordersProcessed}</td><td>${r.uploadsCount}</td><td>${r.copiesChecked}</td><td>${r.ticketsReplied}</td><td><strong>${r.totalActions}</strong></td></tr>`).join('')}</tbody>
      </table></div>`;

  card.innerHTML = `<div class="rp-ol-head"><strong>Monthly Output Ledger (${esc(monthPrefix)})</strong><span>Fair task counts — no clock-in hours required</span></div>${body}`;
}

function syncStudentQuietWindowBanner(): void {
  const quiet = readQuietWindow();
  const state = evaluateOfficeQuietWindow(quiet);
  const targets = ['view-feedback', 'view-books'];
  for (const viewId of targets) {
    const view = document.getElementById(viewId);
    if (!view) continue;
    let bar = view.querySelector<HTMLElement>('.rp-office-quiet-banner');
    if (!state.active) {
      bar?.remove();
      continue;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'rp-office-quiet-banner';
      bar.setAttribute('role', 'status');
      view.prepend(bar);
    }
    bar.textContent = state.message;
  }
}

function syncOnlineOfficeOps(): void {
  const user = getCurrentUser();
  if (user && isStaffUser(user)) {
    applyHelperSidebarFiltering();
    renderMyDutyTodayCard();
    renderStaffOutputLedgerCard();
    if (!helperRulesPromptedThisLoad && getRole(user) === 'admin') {
      helperRulesPromptedThisLoad = true;
      openHelperPrivacyRulesModal(false);
    }
  } else {
    document.getElementById('rp-my-duty-today-card')?.remove();
  }
  syncStudentQuietWindowBanner();
}

export function initOnlineOfficeOps(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;
  const w = getWin();
  w.__rpOnlineOfficeInit = true;
  w.rpSyncOnlineOfficeOps = syncOnlineOfficeOps;
  w.rpOpenMobileApprovalQueue = openMobileApprovalQueueModal;
  w.rpOpenDraftsPublishQueue = openDraftsPublishQueueModal;
  w.rpOpenPackingBench = openPackingBenchModal;
  w.rpBuildSignedTrackUrl = (orderId: string, sig: string) =>
    buildCompactTrackHashUrl(window.location.href, orderId, sig);
  w.rpIsLiveTestBlindForCurrentUser = (test: Record<string, unknown>) =>
    isLiveTestBlindForHelper(test, getRole(getCurrentUser())).blind;
  w.rpScrubBlindLiveTestForCurrentUser = <T extends Record<string, unknown>>(test: T): T =>
    scrubBlindLiveTestOverridesClient(test, getRole(getCurrentUser()));
  w.rpEvaluateExceptionAlert = evaluateExceptionAlert;
  w.rpNotifyOwnerSensitiveAction = (kind, count, label) => {
    const user = getCurrentUser();
    const res = buildBulkActionOwnerAlert({
      actorName: String(user?.name || user?.Name || 'Helper'),
      actorRole: getRole(user),
      kind,
      count,
      label,
    });
    if (res.shouldAlert) toast(res.message, 'warning');
  };

  // Update idle tracker on admin interactions
  document.addEventListener('click', (ev) => {
    const t = ev.target as HTMLElement | null;
    if (t?.closest('#view-admin')) touchStaffActivity();
  }, { passive: true });

  // Auto-return elevated student-helpers back to Student Dashboard after 2h idle
  idleTimerId = window.setInterval(() => {
    const viewAdmin = document.getElementById('view-admin');
    if (!viewAdmin || viewAdmin.style.display === 'none') return;
    const status = getStaffSessionStatus();
    if (status.expired) {
      touchStaffActivity();
      toast('Staff Mode timed out after 2 hours idle — returned to Student Dashboard.', 'info');
      getWin().navigateTo?.('dashboard', true, true);
    }
  }, 60_000);

  window.addEventListener('beforeunload', () => {
    if (idleTimerId) window.clearInterval(idleTimerId);
  });

  // Initial sync after app boot
  window.setTimeout(syncOnlineOfficeOps, 450);
  window.setTimeout(syncOnlineOfficeOps, 1800);
}
