/**
 * RP Skill | Ranjan Pathshala — Master Zero-Cost Ops & Study UX Module
 *
 * Modular companion to completeOpsPack.ts providing:
 *  - Admin Book Orders: Pick List (by Book), Verify Next Pending Queue (A/R/N/Esc),
 *    UTR Aging Strip, Dispatch Pause toggle, Claim Letter in Delay Reminders, live AWB hints
 *  - Owner Diagnostics: Duplicate Students finder, Today's Staff Actions summary,
 *    Sheet Cell Budget checker, soft >14d backup reminder badge
 *  - Student Dashboard: Steno Grid (A4) print, Export Progress CSV, Readiness Gauge,
 *    inline Exam Name & Daily WPM Goal editor
 *  - Global UX: Focus Mode (Alt+F), Color-Blind Diff toggle, Shortcuts (?) modal,
 *    Ctrl+K Admin Command Palette, Canned Help Desk Replies & Broadcast Templates,
 *    cross-tab logout sync, dynamic page <title> per active tab
 */

import {
  buildGroupedPickListByBook,
  formatPickListText,
  buildMissingParcelClaimLetter,
  validateCourierAwbFormat,
  buildStenoRulingGridPrintHtml,
  buildStudentProgressCsv,
  computeExamReadinessScore,
  computePendingUtrAging,
  findDuplicateStudents,
  computeAdminDailyActionSummary,
  computeNextSrsReview,
  filterDueSrsWords,
  computeTypingKeyErrorHeatmap,
  buildCbtBookmarkedQuestionsPrintHtml,
  type SrsWordItem,
  CANNED_HELPDESK_REPLIES,
  BROADCAST_TEMPLATES,
} from '../utils/masterOpsPack.ts';
import {
  buildThermalShippingLabelsHtml,
  computeRtoReasonBreakdown,
  buildFyBookAccountantCsv,
  buildStreakCertificatePrintHtml,
  checkHolidayDispatchStatus,
  computeBatchRevenueAndBookAttachSummary,
  buildFollowUpQueueItems,
  computeMetronomeIntervalMs,
  pruneStaleLocalStorageEntries,
} from '../utils/finalOpsPack.ts';
import { extractUnshippedPhysicalOrders } from '../utils/bookShipping.ts';
import { escapeHtmlAttr as esc } from '../utils/htmlSafe.ts';

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FOCUS_KEY = 'rp_focus_mode_v1';
const CB_DIFF_KEY = 'rp_cb_diff_v1';
const DYSLEXIC_KEY = 'rp_dyslexic_v1';
const SRS_KEY = 'rp_srs_deck_v1';
const DUP_REVIEWED_KEY = 'rp_dup_reviewed_v1';
const AUDIO_SPEED_KEY = 'rp_audio_speed_preset_v1';
const EXAM_NAME_KEY = 'rp_exam_name_v1';
const WPM_GOAL_KEY = 'rp_daily_wpm_goal_v1';
const LAST_BACKUP_KEY = 'rp_last_backup_ts_v1';

interface PortalWin extends Window {
  portalState?: Record<string, unknown>;
  apiCall?: (action: string, payload?: Record<string, unknown>, silent?: boolean) => Promise<Record<string, unknown>>;
  showToast?: (msg: string, type?: string) => void;
  navigateTo?: (tab: string) => void;
  switchAdminSubtab?: (tab: string) => void;
  handleLogout?: () => void;
  getCbtBookmarkedMcqs?: () => Array<Record<string, unknown>>;
  renderAdminBookOrders?: () => void;
  __rpMasterOpsBound?: boolean;
  __rpLastBookStatusUndo?: { orderId: string; prevStatus: string; nextStatus: string } | null;
}

const getWin = () => window as unknown as PortalWin;
const getSt = () => (getWin().portalState || {}) as Record<string, unknown>;
const getUser = () => (getSt().currentUser || {}) as Record<string, unknown>;
const getRole = () => String(getUser().role || getUser().Role || '').toLowerCase().trim();
const isStaffRole = () => getRole() === 'admin' || getRole() === 'superadmin';
const isOwnerRole = () => getRole() === 'superadmin';

function toast(msg: string, type = 'info') {
  try {
    getWin().showToast?.(msg, type);
  } catch {
    // ignore
  }
}

function openSimpleModal(id: string, kicker: string, title: string, bodyHtml: string, footHtml = '', maxW = '720px') {
  document.getElementById(id)?.remove();
  const modal = document.createElement('div');
  modal.id = id;
  modal.className = 'rp-re-modal-backdrop';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', title);
  modal.innerHTML = `
    <div class="rp-re-modal-card" style="max-width:${esc(maxW)};">
      <div class="rp-re-modal-head">
        <div><span class="rp-re-modal-kicker">${esc(kicker)}</span><h3>${esc(title)}</h3></div>
        <button type="button" class="rp-re-modal-close" aria-label="Close modal">&times;</button>
      </div>
      <div class="rp-halfpage-sheet" style="max-height:70vh; overflow-y:auto;">${bodyHtml}</div>
      ${footHtml ? `<div class="rp-re-modal-foot">${footHtml}</div>` : ''}
    </div>
  `;
  const close = () => {
    document.removeEventListener('keydown', onEsc);
    modal.remove();
  };
  const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onEsc);
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', close);
  modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
  document.body.appendChild(modal);
  return { modal, close };
}

function getBookOrdersList(): Array<Record<string, unknown>> {
  const ad = (getSt().adminData || {}) as Record<string, unknown>;
  return Array.isArray(ad.bookOrders) ? (ad.bookOrders as Array<Record<string, unknown>>) : [];
}

function toggleFocusMode(force?: boolean) {
  const next = typeof force === 'boolean' ? force : !document.body.classList.contains('rp-focus-mode');
  document.body.classList.toggle('rp-focus-mode', next);
  try { window.localStorage.setItem(FOCUS_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  toast(next ? 'Focus Mode ON (Alt+F to exit)' : 'Focus Mode OFF', 'info');
}

function toggleColorBlindDiff(force?: boolean) {
  const cur = document.documentElement.getAttribute('data-rp-cb-diff') === '1';
  const next = typeof force === 'boolean' ? force : !cur;
  if (next) document.documentElement.setAttribute('data-rp-cb-diff', '1');
  else document.documentElement.removeAttribute('data-rp-cb-diff');
  try { window.localStorage.setItem(CB_DIFF_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  toast(next ? 'Color-Blind Diff Palette ON (Blue / Orange)' : 'Standard Diff Palette restored', 'info');
}

function toggleDyslexicFont(force?: boolean) {
  const cur = document.documentElement.getAttribute('data-rp-dyslexic') === '1';
  const next = typeof force === 'boolean' ? force : !cur;
  if (next) document.documentElement.setAttribute('data-rp-dyslexic', '1');
  else document.documentElement.removeAttribute('data-rp-dyslexic');
  try { window.localStorage.setItem(DYSLEXIC_KEY, next ? '1' : '0'); } catch { /* ignore */ }
  toast(next ? 'Readable Spacing Typeface ON' : 'Default typography restored', 'info');
}

function openShortcutsModal() {
  const rows = [
    ['Alt + F', 'Toggle Focus Mode (hide sidebars & chrome)'],
    ['Shift + ?', 'Open Keyboard Shortcuts guide'],
    ['Ctrl / Cmd + K', 'Admin Quick Command Palette (staff only)'],
    ['A / R / N', 'Approve / Reject / Next in Pending Order Queue'],
    ['Esc', 'Close active modal or exit overlay'],
  ];
  const html = `<div style="display:flex; flex-direction:column; gap:8px;">${rows.map(([k, d]) =>
    `<div style="display:flex; justify-content:space-between; gap:12px; align-items:center; padding:6px 0; border-bottom:1px solid var(--border);"><kbd style="padding:3px 8px; border-radius:6px; border:1px solid var(--border); background:var(--surface); font-size:11.5px; font-weight:800;">${esc(k)}</kbd><span style="font-size:12.5px; color:var(--text-muted);">${esc(d)}</span></div>`
  ).join('')}</div>`;
  openSimpleModal('rp-shortcuts-modal', 'Keyboard Navigation', 'Shortcuts & Accessibility', html, '', '480px');
}

function openCommandPalette() {
  if (!isStaffRole()) return;
  const cmds = [
    { label: 'Admin: Book Orders & Shipping', run: () => { getWin().navigateTo?.('admin'); window.setTimeout(() => getWin().switchAdminSubtab?.('books'), 120); } },
    { label: 'Admin: Pending Fee Payments', run: () => { getWin().navigateTo?.('admin'); window.setTimeout(() => getWin().switchAdminSubtab?.('fees'), 120); } },
    { label: 'Admin: Student Directory', run: () => { getWin().navigateTo?.('admin'); window.setTimeout(() => getWin().switchAdminSubtab?.('students'), 120); } },
    { label: 'Admin: Help Desk Tickets', run: () => { getWin().navigateTo?.('admin'); window.setTimeout(() => getWin().switchAdminSubtab?.('feedback'), 120); } },
    { label: 'Open Book Pick List (by Book)', run: openPickListModal },
    { label: 'Open Pending Order Review Queue', run: openPendingQueueModal },
    { label: 'Toggle Dispatch Pause Notice', run: openDispatchPauseModal },
    ...(isOwnerRole() ? [
      { label: 'Scan Duplicate Students', run: openDuplicateStudentsModal },
      { label: 'Check Today\'s Staff Actions', run: openDailyStaffSummaryModal },
      { label: 'Check Workbook Cell Budget', run: runSheetCellBudgetCheck },
    ] : []),
    { label: 'Toggle Focus Mode (Alt+F)', run: () => toggleFocusMode() },
    { label: 'Toggle Color-Blind Diff Colors', run: () => toggleColorBlindDiff() },
  ];
  const { modal, close } = openSimpleModal(
    'rp-cmd-palette-modal',
    'Quick Jump · Ctrl+K',
    'Admin Command Palette',
    `<input id="rp-cmd-search" class="form-control" placeholder="Type a command..." autocomplete="off" style="margin-bottom:10px;" />
     <div id="rp-cmd-list" style="display:flex; flex-direction:column; gap:6px;"></div>`,
    '',
    '520px',
  );
  const inp = modal.querySelector('#rp-cmd-search') as HTMLInputElement | null;
  const listEl = modal.querySelector('#rp-cmd-list') as HTMLElement | null;
  const render = (q = '') => {
    if (!listEl) return;
    const ql = q.trim().toLowerCase();
    const hits = ql ? cmds.filter((c) => c.label.toLowerCase().includes(ql)) : cmds;
    listEl.innerHTML = hits.length
      ? hits.map((c, idx) => `<button type="button" class="btn btn-secondary btn-sm" data-cmd-idx="${idx}" style="justify-content:flex-start;">${esc(c.label)}</button>`).join('')
      : `<div style="font-size:12px; color:var(--text-muted);">No matching commands.</div>`;
    listEl.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number((btn as HTMLElement).getAttribute('data-cmd-idx') || 0);
        close();
        hits[idx]?.run();
      });
    });
  };
  render('');
  inp?.addEventListener('input', () => render(inp.value));
  window.setTimeout(() => inp?.focus(), 40);
}

function openPickListModal() {
  const orders = getBookOrdersList();
  const rows = buildGroupedPickListByBook(orders);
  const text = formatPickListText(orders);
  const tableHtml = rows.length === 0
    ? `<p class="rp-re-modal-note">No approved/packed physical orders waiting to pick right now.</p>`
    : `<div style="overflow-x:auto;"><table class="rp-diag-table"><thead><tr><th>Book Title</th><th>Qty to Pick</th><th>Orders</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td><strong>${esc(r.title)}</strong></td><td class="mono-num"><strong>${r.qty}</strong></td><td class="mono-num" style="font-size:11px;">${esc(r.orderIds.join(', '))}</td></tr>`).join('')
    }</tbody></table></div>`;
  const { modal } = openSimpleModal(
    'rp-pick-list-modal',
    'Packing Table Helper',
    `Grouped Pick List (${rows.reduce((s, r) => s + r.qty, 0)} copies)`,
    tableHtml,
    `<button type="button" class="btn btn-secondary btn-sm" id="rp-pl-copy">Copy Text</button><button type="button" class="btn btn-primary btn-sm" id="rp-pl-print">Print A4</button>`,
    '700px',
  );
  modal.querySelector('#rp-pl-copy')?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); toast('Pick list copied!', 'success'); } catch { toast('Clipboard unavailable.', 'warning'); }
  });
  modal.querySelector('#rp-pl-print')?.addEventListener('click', () => window.print());
}

function openPendingQueueModal() {
  const pending = getBookOrdersList().filter((o) => String(o.status || o.Status || '').toUpperCase().trim() === 'PENDING');
  let idx = 0;
  const { modal, close } = openSimpleModal(
    'rp-pending-queue-modal',
    'Keyboard Queue · A=Approve R=Reject N=Next',
    `Pending Book Orders (${pending.length})`,
    `<div id="rp-pq-body"></div>`,
    `<button type="button" class="btn btn-outline btn-sm" id="rp-pq-reject" style="color:#dc2626;">Reject (R)</button>
     <button type="button" class="btn btn-secondary btn-sm" id="rp-pq-next">Skip / Next (N)</button>
     <button type="button" class="btn btn-success btn-sm" id="rp-pq-approve">Approve (A)</button>`,
    '560px',
  );
  const bodyEl = modal.querySelector('#rp-pq-body') as HTMLElement | null;
  const renderCard = () => {
    if (!bodyEl) return;
    if (!pending.length || idx >= pending.length) {
      bodyEl.innerHTML = `<p style="padding:18px 0; text-align:center; font-weight:700; color:#059669;">All pending book orders in this queue have been reviewed!</p>`;
      return;
    }
    const o = pending[idx];
    const oid = String(o.orderId || o.OrderID || '');
    bodyEl.innerHTML = `<div style="display:flex; flex-direction:column; gap:8px; font-size:13px;">
      <div><span class="mono-num" style="font-weight:800;">${esc(oid)}</span> · <strong>${idx + 1} / ${pending.length}</strong></div>
      <div><strong>${esc(String(o.bookTitle || o.BookTitle || 'Book Order'))}</strong> (${esc(String(o.formatChosen || o.formatType || ''))})</div>
      <div>Student: <strong>${esc(String(o.shippingName || o.userName || 'Student'))}</strong> · Paid: <strong class="mono-num">₹${esc(String(o.amountPaid ?? o.amount ?? 0))}</strong></div>
      <div>UTR / Ref: <code class="mono-num">${esc(String(o.paymentRef || o.PaymentRef || '-'))}</code></div>
      <div>PIN: <span class="mono-num">${esc(String(o.pincode || o.Pincode || '-'))}</span> · ${esc(String(o.shippingAddress || o.ShippingAddress || ''))}</div>
    </div>`;
  };
  const act = async (status: 'APPROVED' | 'REJECTED') => {
    if (idx >= pending.length) return;
    const oid = String(pending[idx].orderId || pending[idx].OrderID || '');
    const apiCall = getWin().apiCall;
    if (typeof apiCall !== 'function') return;
    const res = await apiCall('updateBookOrderStatus', { orderId: oid, status });
    if (res && res.success) {
      toast(`${oid} marked ${status}.`, 'success');
      pending[idx].status = status;
      idx += 1;
      renderCard();
    } else {
      toast(String(res?.message || 'Could not update order status.'), 'error');
    }
  };
  modal.querySelector('#rp-pq-approve')?.addEventListener('click', () => act('APPROVED'));
  modal.querySelector('#rp-pq-reject')?.addEventListener('click', () => act('REJECTED'));
  modal.querySelector('#rp-pq-next')?.addEventListener('click', () => { idx += 1; renderCard(); });
  const onKey = (ev: KeyboardEvent) => {
    if (!document.body.contains(modal)) { document.removeEventListener('keydown', onKey); return; }
    const tag = (ev.target as HTMLElement | null)?.tagName || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (ev.key.toLowerCase() === 'a') act('APPROVED');
    else if (ev.key.toLowerCase() === 'r') act('REJECTED');
    else if (ev.key.toLowerCase() === 'n') { idx += 1; renderCard(); }
    else if (ev.key === 'Escape') { document.removeEventListener('keydown', onKey); close(); }
  };
  document.addEventListener('keydown', onKey);
  renderCard();
}

async function openDispatchPauseModal() {
  const apiCall = getWin().apiCall;
  let active = false;
  let message = '';
  let resumeDate = '';
  if (typeof apiCall === 'function') {
    try {
      const cur = await apiCall('getDispatchPauseNotice', {}, true);
      if (cur && cur.success) {
        active = Boolean(cur.active);
        message = String(cur.message || '');
        resumeDate = String(cur.resumeDate || '');
      }
    } catch { /* ignore */ }
  }
  const { modal, close } = openSimpleModal(
    'rp-dispatch-pause-modal',
    'Holiday / Festival Banner',
    'Book Dispatch Pause Notice',
    `<div style="display:flex; flex-direction:column; gap:10px;">
      <label style="display:flex; gap:8px; align-items:center; font-weight:700;"><input type="checkbox" id="rp-dp-active" ${active ? 'checked' : ''} /> Show dispatch pause banner in Book Store</label>
      <label class="rp-ops-label">Message<textarea id="rp-dp-msg" class="form-control" rows="3" maxlength="240" placeholder="e.g. Printing desk is closed for Diwali. Orders placed now will dispatch on Tuesday.">${esc(message)}</textarea></label>
      <label class="rp-ops-label">Expected Resume Date<input id="rp-dp-date" type="date" class="form-control" value="${esc(resumeDate)}" /></label>
    </div>`,
    `<button type="button" class="btn btn-primary btn-sm" id="rp-dp-save">Save Notice</button>`,
    '480px',
  );
  modal.querySelector('#rp-dp-save')?.addEventListener('click', async () => {
    if (typeof apiCall !== 'function') return;
    const res = await apiCall('saveDispatchPauseNotice', {
      active: Boolean((modal.querySelector('#rp-dp-active') as HTMLInputElement | null)?.checked),
      message: String((modal.querySelector('#rp-dp-msg') as HTMLTextAreaElement | null)?.value || '').trim(),
      resumeDate: String((modal.querySelector('#rp-dp-date') as HTMLInputElement | null)?.value || '').trim(),
    });
    if (res && res.success) {
      toast('Dispatch pause notice updated!', 'success');
      close();
    } else {
      toast(String(res?.message || 'Could not save notice.'), 'error');
    }
  });
}

function openThermalStickersModal() {
  const orders = extractUnshippedPhysicalOrders(getBookOrdersList(), { includeShipped: false });
  const html = buildThermalShippingLabelsHtml(orders);
  const { modal } = openSimpleModal(
    'rp-thermal-stickers-modal',
    '4x6 Thermal Printer Sheet',
    `Courier Stickers (${orders.length} ready parcels)`,
    html,
    '<button type="button" class="btn btn-primary btn-sm" id="rp-ts-print">Print Stickers</button>',
    '760px',
  );
  modal.querySelector('#rp-ts-print')?.addEventListener('click', () => window.print());
}

function openBulkBookStatusModal() {
  const orders = getBookOrdersList();
  const pending = orders.filter((o) => String(o.status || o.Status || '').toUpperCase().trim() === 'PENDING');
  const approved = orders.filter((o) => String(o.status || o.Status || '').toUpperCase().trim() === 'APPROVED');
  const { modal, close } = openSimpleModal(
    'rp-bulk-book-status-modal',
    'Batch Queue Actions',
    'Bulk Book Order Status',
    `<div style="display:flex; flex-direction:column; gap:10px; font-size:13px;">
      <p style="margin:0; color:var(--text-muted);">Run verified batch status transitions safely with server-side stock checks:</p>
      <button type="button" class="btn btn-success btn-sm" id="rp-bs-approve-all" ${pending.length ? '' : 'disabled'}>Approve All PENDING (${pending.length})</button>
      <button type="button" class="btn btn-primary btn-sm" id="rp-bs-ship-all" ${approved.length ? '' : 'disabled'}>Mark All APPROVED as SHIPPED (${approved.length})</button>
    </div>`,
    '',
    '460px',
  );
  const runBatch = async (list: Array<Record<string, unknown>>, nextStatus: string, prevStatus: string) => {
    const apiCall = getWin().apiCall;
    if (typeof apiCall !== 'function' || !list.length) return;
    let okCount = 0;
    for (const o of list) {
      const oid = String(o.orderId || o.OrderID || '').trim();
      if (!oid) continue;
      const res = await apiCall('updateBookOrderStatus', { orderId: oid, status: nextStatus }, true);
      if (res && res.success) {
        o.status = nextStatus;
        okCount += 1;
        getWin().__rpLastBookStatusUndo = { orderId: oid, prevStatus, nextStatus };
      }
    }
    toast(`Updated ${okCount}/${list.length} orders to ${nextStatus}.`, okCount ? 'success' : 'warning');
    close();
    getWin().renderAdminBookOrders?.();
  };
  modal.querySelector('#rp-bs-approve-all')?.addEventListener('click', () => runBatch(pending, 'APPROVED', 'PENDING'));
  modal.querySelector('#rp-bs-ship-all')?.addEventListener('click', () => runBatch(approved, 'SHIPPED', 'APPROVED'));
}

async function undoLastBookStatusAction() {
  const undo = getWin().__rpLastBookStatusUndo;
  const apiCall = getWin().apiCall;
  if (!undo || typeof apiCall !== 'function') {
    toast('No recent status change to undo in this session.', 'info');
    return;
  }
  const res = await apiCall('updateBookOrderStatus', { orderId: undo.orderId, status: undo.prevStatus });
  if (res && res.success) {
    const ord = getBookOrdersList().find((o) => String(o.orderId || o.OrderID || '') === undo.orderId);
    if (ord) ord.status = undo.prevStatus;
    toast(`Reverted ${undo.orderId} back to ${undo.prevStatus}.`, 'success');
    getWin().__rpLastBookStatusUndo = null;
    getWin().renderAdminBookOrders?.();
  } else {
    toast(String(res?.message || 'Could not undo order status.'), 'error');
  }
}

function openRtoAnalyticsModal() {
  const rows = computeRtoReasonBreakdown(getBookOrdersList());
  const html = rows.length === 0
    ? '<p class="rp-re-modal-note">No RTO, rejected, cancelled, or refunded book orders recorded.</p>'
    : `<table class="rp-diag-table"><thead><tr><th>Failure / Return Bucket</th><th>Orders</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td>${esc(r.reason)}</td><td class="mono-num"><strong>${r.count}</strong></td></tr>`).join('')
    }</tbody></table>`;
  openSimpleModal('rp-rto-stats-modal', 'Logistics Diagnostics', 'RTO & Return Reason Breakdown', html, '', '520px');
}

async function openRestockDemandModal() {
  const apiCall = getWin().apiCall;
  if (typeof apiCall !== 'function') return;
  const res = await apiCall('getBookRestockInterest', {});
  const items = Array.isArray(res?.items) ? (res.items as Array<Record<string, unknown>>) : [];
  const html = items.length === 0
    ? '<p class="rp-re-modal-note">No out-of-stock restock requests logged yet.</p>'
    : `<table class="rp-diag-table"><thead><tr><th>Book ID</th><th>Requests</th><th>Unique</th></tr></thead><tbody>${
      items.map((r) => `<tr><td class="mono-num">${esc(String(r.bookId || ''))}</td><td class="mono-num"><strong>${Number(r.count || 0)}</strong></td><td class="mono-num">${Number(r.uniqueStudents || 0)}</td></tr>`).join('')
    }</tbody></table>`;
  openSimpleModal('rp-restock-demand-modal', 'Print Reorder Demand', 'Out-of-Stock Restock Requests', html, '', '520px');
}

function openFyAccountantCsvModal() {
  const curYr = new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const fyOpts = [`${curYr}-${String((curYr + 1) % 100).padStart(2, '0')}`, `${curYr - 1}-${String(curYr % 100).padStart(2, '0')}`];
  const { modal, close } = openSimpleModal(
    'rp-fy-csv-modal',
    'Apr–Mar India FY Export',
    'Book Store Accountant CSV',
    `<div style="display:flex; flex-direction:column; gap:10px;">
      <label class="rp-ops-label">Financial Year<select id="rp-fy-sel" class="form-control">${fyOpts.map((f) => `<option value="${esc(f)}">FY ${esc(f)}</option>`).join('')}</select></label>
      <label style="display:flex; gap:8px; align-items:center; font-size:12.5px; font-weight:700;"><input type="checkbox" id="rp-fy-strip" checked /> Strip Student Name &amp; Mobile (Accountant / Privacy Mode)</label>
    </div>`,
    '<button type="button" class="btn btn-primary btn-sm" id="rp-fy-dl">Download FY CSV</button>',
    '460px',
  );
  modal.querySelector('#rp-fy-dl')?.addEventListener('click', () => {
    const fy = String((modal.querySelector('#rp-fy-sel') as HTMLSelectElement | null)?.value || fyOpts[0]);
    const strip = Boolean((modal.querySelector('#rp-fy-strip') as HTMLInputElement | null)?.checked);
    const csv = buildFyBookAccountantCsv(getBookOrdersList(), fy, strip);
    triggerCsvDownload(`rp-books-FY-${fy}${strip ? '-redacted' : ''}.csv`, csv);
    toast(`Exported FY ${fy} book orders CSV!`, 'success');
    close();
  });
}

function openBatchAttachRevenueModal() {
  const ad = (getSt().adminData || {}) as Record<string, unknown>;
  const users = Array.isArray(ad.users) ? (ad.users as Array<Record<string, unknown>>) : [];
  const fees = Array.isArray(ad.feePayments) ? (ad.feePayments as Array<Record<string, unknown>>) : [];
  const rows = computeBatchRevenueAndBookAttachSummary(users, fees, getBookOrdersList());
  const html = rows.length === 0
    ? '<p class="rp-re-modal-note">Load student & fee data first to compute batch revenue.</p>'
    : `<div style="overflow-x:auto;"><table class="rp-diag-table"><thead><tr><th>Batch</th><th>Students</th><th>Fee Rev</th><th>Book Buyers</th><th>Book Rev</th><th>Attach %</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td><strong>${esc(r.batch)}</strong></td><td class="mono-num">${r.students}</td><td class="mono-num">₹${r.feeRevenueInr.toLocaleString('en-IN')}</td><td class="mono-num">${r.bookBuyers}</td><td class="mono-num">₹${r.bookRevenueInr.toLocaleString('en-IN')}</td><td class="mono-num"><strong>${r.attachRatePct}%</strong></td></tr>`).join('')
    }</tbody></table></div>`;
  openSimpleModal('rp-batch-attach-modal', 'One-Room Unit Economics', 'Per-Batch Revenue & Book Attach Rate', html, '', '680px');
}

function openFollowUpQueueModal() {
  const ad = (getSt().adminData || {}) as Record<string, unknown>;
  const users = Array.isArray(ad.users) ? (ad.users as Array<Record<string, unknown>>) : [];
  const items = buildFollowUpQueueItems(users);
  const html = items.length === 0
    ? '<p class="rp-re-modal-note">No students expiring within 7 days (or expired within 30 days) with valid 10-digit WhatsApp numbers.</p>'
    : `<div style="display:flex; flex-direction:column; gap:8px;">${items.slice(0, 40).map((it) =>
      `<div style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:8px; border:1px solid var(--border); border-radius:8px;">
        <div style="font-size:12px;"><strong>${esc(it.name)}</strong> (${esc(it.batch)}) · <span class="mono-num">${it.daysLeft < 0 ? `Expired ${Math.abs(it.daysLeft)}d ago` : `${it.daysLeft}d left`}</span></div>
        <a href="${esc(it.waUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm">WhatsApp</a>
      </div>`).join('')}</div>`;
  openSimpleModal('rp-followup-queue-modal', 'Plan Renewal Outreach', `WhatsApp Follow-Up Queue (${items.length})`, html, '', '620px');
}

function openDuplicateStudentsModal() {
  const ad = (getSt().adminData || {}) as Record<string, unknown>;
  const users = Array.isArray(ad.users) ? (ad.users as Array<Record<string, unknown>>) : [];
  const groups = findDuplicateStudents(users);
  let reviewed: string[] = [];
  try { reviewed = JSON.parse(window.localStorage.getItem(DUP_REVIEWED_KEY) || '[]'); } catch { reviewed = []; }
  const html = groups.length === 0
    ? `<p class="rp-re-modal-note">No duplicate emails or phone numbers detected across ${users.length} accounts.</p>`
    : groups.map((g, gi) => {
      const done = reviewed.includes(`${g.reason}:${g.key}`);
      return `<div style="padding:8px 0; border-bottom:1px solid var(--border); font-size:12.5px; opacity:${done ? '0.55' : '1'};">
        <div style="display:flex; justify-content:space-between; gap:8px; align-items:center;">
          <div><strong>${esc(g.reason.toUpperCase())}:</strong> <code>${esc(g.key)}</code> (${g.userIds.length} accounts)</div>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-outline btn-sm" data-dup-copy="${gi}">Copy IDs</button>
            <button type="button" class="btn btn-secondary btn-sm" data-dup-rev="${esc(`${g.reason}:${g.key}`)}">${done ? 'Reviewed ✓' : 'Mark Reviewed'}</button>
          </div>
        </div>
        <span style="color:var(--text-muted);">${g.names.map((nm, i) => `${esc(nm)} (${esc(g.userIds[i] || '')})`).join(', ')}</span>
      </div>`;
    }).join('');
  const { modal } = openSimpleModal('rp-dup-students-modal', 'Directory Hygiene', `Duplicate Students (${groups.length})`, html, '', '660px');
  modal.querySelectorAll('[data-dup-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number((btn as HTMLElement).getAttribute('data-dup-copy') || 0);
      const ids = (groups[idx]?.userIds || []).join(', ');
      try { await navigator.clipboard.writeText(ids); toast('User IDs copied!', 'success'); } catch { toast(ids, 'info'); }
    });
  });
  modal.querySelectorAll('[data-dup-rev]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tag = (btn as HTMLElement).getAttribute('data-dup-rev') || '';
      if (tag && !reviewed.includes(tag)) reviewed.push(tag);
      try { window.localStorage.setItem(DUP_REVIEWED_KEY, JSON.stringify(reviewed.slice(-100))); } catch { /* ignore */ }
      btn.textContent = 'Reviewed ✓';
    });
  });
}

function openDailyStaffSummaryModal() {
  const ad = (getSt().adminData || {}) as Record<string, unknown>;
  const logs = Array.isArray(ad.activityLogs) ? (ad.activityLogs as Array<Record<string, unknown>>) : [];
  const rows = computeAdminDailyActionSummary(logs);
  const total = rows.reduce((s, r) => s + r.count, 0);
  const html = rows.length === 0
    ? `<p class="rp-re-modal-note">No activity log entries recorded for today yet.</p>`
    : `<div style="margin-bottom:8px;"><strong>${total}</strong> total actions today (${esc(new Date().toISOString().slice(0, 10))})</div>
       <table class="rp-diag-table"><thead><tr><th>Account</th><th>Actions</th></tr></thead><tbody>${
         rows.map((r) => `<tr><td>${esc(r.actor)}</td><td class="mono-num"><strong>${r.count}</strong></td></tr>`).join('')
       }</tbody></table>`;
  openSimpleModal('rp-staff-summary-modal', 'Audit Pulse', 'Today\'s Admin & Staff Actions', html, '', '540px');
}

async function runSheetCellBudgetCheck() {
  const apiCall = getWin().apiCall;
  if (typeof apiCall !== 'function') return;
  const res = await apiCall('getSheetCellBudget', {});
  if (!res || !res.success) {
    toast(String(res?.message || 'Unable to check workbook cell budget.'), 'warning');
    return;
  }
  const top = Array.isArray(res.topSheets) ? (res.topSheets as Array<Record<string, unknown>>) : [];
  const html = `<div style="margin-bottom:10px; font-size:13px;">
      <strong>${Number(res.totalCells || 0).toLocaleString('en-IN')}</strong> / ${Number(res.maxCells || 10000000).toLocaleString('en-IN')} cells used (<strong>${esc(String(res.usedPercent || 0))}%</strong>)
    </div>
    <table class="rp-diag-table"><thead><tr><th>Tab</th><th>Rows</th><th>Cols</th><th>Cells</th></tr></thead><tbody>${
      top.map((s) => `<tr><td>${esc(String(s.name || ''))}</td><td class="mono-num">${Number(s.rows || 0)}</td><td class="mono-num">${Number(s.cols || 0)}</td><td class="mono-num">${Number(s.cells || 0).toLocaleString('en-IN')}</td></tr>`).join('')
    }</tbody></table>`;
  openSimpleModal('rp-cell-budget-modal', 'Capacity Diagnostics', 'Workbook Cell Budget', html, '', '600px');
}

function syncAdminExtras() {
  if (!isStaffRole()) return;

  // 1. Admin Book Orders toolbar extras
  const botBar = document.getElementById('rp-book-ops-toolbar');
  if (botBar && !botBar.querySelector('#rp-pick-list-btn')) {
    const actions = botBar.querySelector('.rp-bot-actions');
    if (actions) {
      const orders = getBookOrdersList();
      const ad = (getSt().adminData || {}) as Record<string, unknown>;
      const fees = Array.isArray(ad.feePayments) ? (ad.feePayments as Array<Record<string, unknown>>) : [];
      const aging = computePendingUtrAging(fees, orders);
      if (aging.from24to48h > 0 || aging.over48h > 0) {
        let strip = botBar.querySelector('.rp-utr-aging-strip') as HTMLElement | null;
        if (!strip) {
          strip = document.createElement('div');
          strip.className = 'rp-utr-aging-strip';
          botBar.insertBefore(strip, actions);
        }
        strip.innerHTML = `<i class="fa-solid fa-hourglass-half" aria-hidden="true"></i> Pending UTR aging: <strong>${aging.under24h}</strong> fresh · <strong>${aging.from24to48h}</strong> 24–48h · <strong class="is-crit">${aging.over48h}</strong> &gt;48h`;
      }
      const addBtn = (id: string, label: string, cls: string, fn: () => void) => {
        if (actions.querySelector(`#${id}`)) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.id = id;
        b.className = cls;
        b.textContent = label;
        b.addEventListener('click', fn);
        actions.appendChild(b);
      };
      addBtn('rp-pick-list-btn', 'Pick List (by Book)', 'btn btn-secondary btn-sm', openPickListModal);
      addBtn('rp-thermal-btn', '4×6 Stickers', 'btn btn-secondary btn-sm', openThermalStickersModal);
      addBtn('rp-pending-queue-btn', 'Verify Next Pending', 'btn btn-secondary btn-sm', openPendingQueueModal);
      addBtn('rp-bulk-status-btn', 'Bulk Status', 'btn btn-secondary btn-sm', openBulkBookStatusModal);
      addBtn('rp-undo-status-btn', 'Undo Last', 'btn btn-outline btn-sm', undoLastBookStatusAction);
      addBtn('rp-rto-stats-btn', 'RTO Stats', 'btn btn-outline btn-sm', openRtoAnalyticsModal);
      addBtn('rp-restock-demand-btn', 'Restock Demand', 'btn btn-outline btn-sm', openRestockDemandModal);
      addBtn('rp-fy-csv-btn', 'FY CSV', 'btn btn-outline btn-sm', openFyAccountantCsvModal);
      addBtn('rp-dispatch-pause-btn', 'Dispatch Pause', 'btn btn-outline btn-sm', openDispatchPauseModal);

      const holidays = Array.isArray(ad.holidays) ? (ad.holidays as Array<{ date?: string; title?: string }>) : [];
      const hStat = checkHolidayDispatchStatus(holidays);
      if (hStat.isHoliday && !botBar.querySelector('.rp-holiday-dispatch-hint')) {
        const hb = document.createElement('div');
        hb.className = 'rp-holiday-dispatch-hint rp-utr-aging-strip';
        hb.innerHTML = `<i class="fa-solid fa-calendar-day" aria-hidden="true"></i> Today is listed as holiday (<strong>${esc(hStat.title)}</strong>) — consider enabling Dispatch Pause notice.`;
        botBar.insertBefore(hb, actions);
      }
    }
  }

  // 2. Owner diagnostics extras
  const diagCard = document.getElementById('as-owner-diag-backup-card');
  if (diagCard && isOwnerRole() && !diagCard.querySelector('#rp-owner-dup-btn')) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex; flex-wrap:wrap; gap:8px; margin-top:10px; align-items:center;';
    const mk = (id: string, label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = id;
      b.className = 'btn btn-secondary btn-sm';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };
    row.appendChild(mk('rp-owner-dup-btn', 'Duplicate Students', openDuplicateStudentsModal));
    row.appendChild(mk('rp-owner-staff-sum-btn', 'Today\'s Staff Actions', openDailyStaffSummaryModal));
    row.appendChild(mk('rp-owner-cell-budget-btn', 'Sheet Cell Budget', runSheetCellBudgetCheck));
    row.appendChild(mk('rp-owner-batch-attach-btn', 'Batch Attach & Revenue', openBatchAttachRevenueModal));
    row.appendChild(mk('rp-owner-followup-btn', 'WA Follow-Up Queue', openFollowUpQueueModal));
    try {
      const lastBackupTs = Number(window.localStorage.getItem(LAST_BACKUP_KEY) || 0) || 0;
      const daysAgo = lastBackupTs > 0 ? Math.floor((Date.now() - lastBackupTs) / 86400000) : 999;
      if (daysAgo > 14) {
        const badge = document.createElement('span');
        badge.className = 'rp-readiness-pill';
        badge.style.color = '#b45309';
        badge.textContent = lastBackupTs > 0 ? `Backup due (${daysAgo}d ago)` : 'Export a backup snapshot regularly';
        row.appendChild(badge);
      }
    } catch { /* ignore */ }
    diagCard.appendChild(row);
  }

  // 3. Canned Help Desk replies picker
  const fbTa = document.getElementById('admin-feedback-reply-text') as HTMLTextAreaElement | null;
  if (fbTa && fbTa.parentElement && !document.getElementById('rp-canned-replies-bar')) {
    const bar = document.createElement('div');
    bar.id = 'rp-canned-replies-bar';
    bar.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; margin-bottom:6px;';
    CANNED_HELPDESK_REPLIES.forEach((tpl) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-outline btn-sm';
      b.style.cssText = 'font-size:11px; padding:2px 8px;';
      b.textContent = tpl.label;
      b.addEventListener('click', () => { fbTa.value = tpl.text; fbTa.focus(); });
      bar.appendChild(b);
    });
    fbTa.parentElement.insertBefore(bar, fbTa);
  }

  // 4. Broadcast templates picker
  const alertTa = document.getElementById('admin-alert-message') as HTMLTextAreaElement | null;
  if (alertTa && alertTa.parentElement && !document.getElementById('rp-broadcast-tpl-bar')) {
    const bar = document.createElement('div');
    bar.id = 'rp-broadcast-tpl-bar';
    bar.style.cssText = 'display:flex; flex-wrap:wrap; gap:6px; margin-bottom:6px;';
    BROADCAST_TEMPLATES.forEach((tpl) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-outline btn-sm';
      b.style.cssText = 'font-size:11px; padding:2px 8px;';
      b.textContent = tpl.label;
      b.addEventListener('click', () => { alertTa.value = tpl.text; alertTa.focus(); });
      bar.appendChild(b);
    });
    alertTa.parentElement.insertBefore(bar, alertTa);
  }

  // 5. Delay Reminders modal Claim Letter injection
  const delayModal = document.getElementById('rp-delay-reminders-modal');
  if (delayModal && !delayModal.querySelector('[data-claim-idx]')) {
    const rows = delayModal.querySelectorAll('.rp-delay-row');
    const orders = getBookOrdersList().filter((o) => String(o.status || o.Status || '').toUpperCase() === 'SHIPPED');
    rows.forEach((row, idx) => {
      const actDiv = row.querySelector('div[style*="flex-shrink:0"]');
      if (!actDiv || !orders[idx]) return;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-outline btn-sm';
      b.setAttribute('data-claim-idx', String(idx));
      b.textContent = 'Claim Letter';
      b.addEventListener('click', () => {
        const o = orders[idx];
        const letter = buildMissingParcelClaimLetter({
          orderId: String(o.orderId || o.OrderID || ''),
          courierPartner: String(o.courierPartner || o.courierName || 'India Post'),
          trackingNumber: String(o.trackingNumber || ''),
          shippingName: String(o.shippingName || o.userName || 'Student'),
          pincode: String(o.pincode || ''),
          amountPaid: Number(o.amountPaid ?? o.amount ?? 0) || 0,
        });
        openSimpleModal(
          'rp-claim-letter-modal',
          'Missing Parcel Complaint',
          `Claim Letter · ${String(o.orderId || '')}`,
          `<pre style="white-space:pre-wrap; font-size:12px; line-height:1.5; margin:0;">${esc(letter)}</pre>`,
          `<button type="button" class="btn btn-primary btn-sm" id="rp-cl-copy">Copy Letter</button>`,
          '620px',
        ).modal.querySelector('#rp-cl-copy')?.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(letter); toast('Claim letter copied!', 'success'); } catch { toast('Clipboard blocked.', 'warning'); }
        });
      });
      actDiv.appendChild(b);
    });
  }

  // 6. Live AWB format hint in India Post importer modal
  const pasteTa = document.getElementById('rp-post-paste-ta') as HTMLTextAreaElement | null;
  if (pasteTa && !pasteTa.getAttribute('data-rp-awb-bound')) {
    pasteTa.setAttribute('data-rp-awb-bound', '1');
    const hint = document.createElement('div');
    hint.id = 'rp-awb-format-hint';
    hint.className = 'rp-inline-ops-hint';
    pasteTa.insertAdjacentElement('afterend', hint);
    pasteTa.addEventListener('input', () => {
      const firstLine = pasteTa.value.split('\n').map((l) => l.trim()).find(Boolean) || '';
      const parts = firstLine.split(/[\s,]+/);
      if (parts.length >= 2) {
        const chk = validateCourierAwbFormat('India Post', parts[1]);
        hint.textContent = chk.message;
        hint.className = chk.valid ? 'rp-inline-ops-hint is-good' : 'rp-inline-ops-hint is-bad';
      } else {
        hint.textContent = '';
      }
    });
  }
}

function syncStudentDashboardExtras() {
  const card = document.getElementById('rp-exam-countdown-card');
  if (!card) return;
  const right = card.querySelector('.rp-ec-right');
  const left = card.querySelector('.rp-ec-left > div');
  if (!right || !left) return;

  if (!card.querySelector('#rp-ec-readiness-pill')) {
    const st = getSt();
    const hist = Array.isArray(st.allTestHistoryList) ? (st.allTestHistoryList as Array<Record<string, unknown>>) : [];
    const latest = hist.slice(-5);
    const avgAcc = latest.length ? latest.reduce((s, r) => s + (Number(r.accuracy ?? r.Accuracy ?? 0) || 0), 0) / latest.length : 78;
    const avgWpm = latest.length ? latest.reduce((s, r) => s + (Number(r.wpm ?? r.WPM ?? 0) || 0), 0) / latest.length : 60;
    const goalWpm = Number(window.localStorage.getItem(WPM_GOAL_KEY) || 100) || 100;
    const rd = computeExamReadinessScore({
      avgAccuracy: avgAcc,
      avgWpm,
      targetWpm: goalWpm,
    });
    const pill = document.createElement('span');
    pill.id = 'rp-ec-readiness-pill';
    pill.className = 'rp-readiness-pill';
    pill.textContent = `Readiness: ${rd.score}/100 · ${rd.band}`;
    left.appendChild(pill);
  }

  const addMini = (id: string, label: string, fn: () => void) => {
    if (right.querySelector(`#${id}`)) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.className = 'btn btn-secondary btn-sm';
    b.textContent = label;
    b.addEventListener('click', fn);
    right.appendChild(b);
  };

  addMini('rp-ec-grid-btn', 'Steno Grid (A4)', () => {
    const html = buildStenoRulingGridPrintHtml({ studentName: String(getUser().name || 'Student'), lineCount: 24 });
    const { modal } = openSimpleModal('rp-steno-grid-modal', 'Printable Practice Sheet', 'A4 Steno Ruling Grid', html, '<button type="button" class="btn btn-primary btn-sm" id="rp-sg-print">Print A4</button>', '780px');
    modal.querySelector('#rp-sg-print')?.addEventListener('click', () => window.print());
  });

  addMini('rp-ec-csv-btn', 'Export CSV', () => {
    const st = getSt();
    const hist = Array.isArray(st.allTestHistoryList) ? (st.allTestHistoryList as Array<Record<string, unknown>>) : [];
    const csv = buildStudentProgressCsv(hist);
    triggerCsvDownload(`rp-progress-${new Date().toISOString().slice(0, 10)}.csv`, csv);
    toast('Progress history CSV downloaded!', 'success');
  });

  addMini('rp-ec-goal-btn', 'Edit Goal', () => {
    const curExam = window.localStorage.getItem(EXAM_NAME_KEY) || 'SSC Steno / High Court';
    const curWpm = window.localStorage.getItem(WPM_GOAL_KEY) || '100';
    const { modal, close } = openSimpleModal(
      'rp-goal-edit-modal',
      'Personal Target',
      'Exam Name & WPM Goal',
      `<div style="display:flex; flex-direction:column; gap:10px;">
        <label class="rp-ops-label">Target Exam Name<input id="rp-ge-name" class="form-control" maxlength="60" value="${esc(curExam)}" /></label>
        <label class="rp-ops-label">Daily WPM Goal<input id="rp-ge-wpm" type="number" class="form-control" min="20" max="200" value="${esc(curWpm)}" /></label>
      </div>`,
      '<button type="button" class="btn btn-primary btn-sm" id="rp-ge-save">Save Goal</button>',
      '420px',
    );
    modal.querySelector('#rp-ge-save')?.addEventListener('click', () => {
      try {
        window.localStorage.setItem(EXAM_NAME_KEY, String((modal.querySelector('#rp-ge-name') as HTMLInputElement | null)?.value || curExam).trim());
        window.localStorage.setItem(WPM_GOAL_KEY, String((modal.querySelector('#rp-ge-wpm') as HTMLInputElement | null)?.value || curWpm).trim());
      } catch { /* ignore */ }
      toast('Goal saved!', 'success');
      close();
      (window as unknown as { __rpSyncCompleteOpsPack?: () => void }).__rpSyncCompleteOpsPack?.();
    });
  });

  addMini('rp-ec-srs-btn', 'Flashcards (SRS)', openSrsFlashcardModal);
  addMini('rp-ec-heatmap-btn', 'Key Heatmap', openKeyHeatmapModal);
  addMini('rp-ec-mcqs-btn', 'Saved MCQs', openSavedMcqsPrintModal);
  addMini('rp-ec-cert-btn', 'Streak Award', openStreakCertificateModal);
  addMini('rp-ec-metro-btn', 'Metronome', openMetronomeModal);
  addMini('rp-ec-timer-btn', 'Exam Timer', openExamLockTimerModal);
  addMini('rp-ec-focus-btn', 'Focus Mode', () => toggleFocusMode());
  addMini('rp-ec-cb-btn', 'CB Diff', () => toggleColorBlindDiff());
  addMini('rp-ec-dys-btn', 'Readable Type', () => toggleDyslexicFont());
  addMini('rp-ec-kbd-btn', '?', openShortcutsModal);
}

function readWeakWordsDeck(): SrsWordItem[] {
  const byWord = new Map<string, SrsWordItem>();
  try {
    const saved = JSON.parse(window.localStorage.getItem(SRS_KEY) || '[]') as SrsWordItem[];
    if (Array.isArray(saved)) saved.forEach((x) => { if (x?.word) byWord.set(x.word.toLowerCase(), x); });
  } catch { /* ignore */ }
  for (const key of ['steno_weak_outlines_vault_v1', 'rp_skill_weak_outlines_vault_v1']) {
    try {
      const raw = JSON.parse(window.localStorage.getItem(key) || '[]') as Array<string | Record<string, unknown>>;
      if (Array.isArray(raw)) {
        raw.forEach((it) => {
          const w = typeof it === 'string' ? it.trim() : String(it?.word || it?.text || '').trim();
          if (w && !byWord.has(w.toLowerCase())) byWord.set(w.toLowerCase(), { word: w, intervalDays: 0, reps: 0, nextReviewAt: 0 });
        });
      }
    } catch { /* ignore */ }
  }
  return Array.from(byWord.values());
}

function openSrsFlashcardModal() {
  const deck = readWeakWordsDeck();
  const due = filterDueSrsWords(deck);
  let idx = 0;
  const { modal } = openSimpleModal(
    'rp-srs-modal',
    'Spaced Repetition + Voice Readout',
    `Weak-Outline Flashcards (${due.length} due / ${deck.length} total)`,
    '<div id="rp-srs-body"></div>',
    `<button type="button" class="btn btn-outline btn-sm" id="rp-srs-speak">Speak</button>
     <button type="button" class="btn btn-secondary btn-sm" id="rp-srs-again">Again (1d)</button>
     <button type="button" class="btn btn-primary btn-sm" id="rp-srs-good">Good</button>
     <button type="button" class="btn btn-success btn-sm" id="rp-srs-easy">Easy</button>`,
    '480px',
  );
  const bodyEl = modal.querySelector('#rp-srs-body') as HTMLElement | null;
  const render = () => {
    if (!bodyEl) return;
    if (!due.length || idx >= due.length) {
      bodyEl.innerHTML = `<p style="text-align:center; padding:18px 0;">${deck.length === 0 ? 'Add weak words in Weak Vault or Dictation review to drill flashcards here.' : 'All due flashcards completed for today!'}</p>`;
      return;
    }
    const cur = due[idx];
    bodyEl.innerHTML = `<div style="text-align:center; padding:16px 8px;">
      <div style="font-size:11px; color:var(--text-muted);">Card ${idx + 1} of ${due.length} · Reps: ${cur.reps || 0}</div>
      <div style="font-size:26px; font-weight:800; margin:12px 0;">${esc(cur.word)}</div>
    </div>`;
  };
  const grade = (q: 'again' | 'good' | 'easy') => {
    if (idx >= due.length) return;
    const updated = computeNextSrsReview(due[idx], q);
    const full = deck.filter((d) => d.word.toLowerCase() !== updated.word.toLowerCase());
    full.push(updated);
    try { window.localStorage.setItem(SRS_KEY, JSON.stringify(full.slice(-200))); } catch { /* ignore */ }
    idx += 1;
    render();
  };
  modal.querySelector('#rp-srs-speak')?.addEventListener('click', () => {
    const word = due[idx]?.word;
    if (!word || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(word);
    u.lang = /[\u0900-\u097F]/.test(word) ? 'hi-IN' : 'en-IN';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  });
  modal.querySelector('#rp-srs-again')?.addEventListener('click', () => grade('again'));
  modal.querySelector('#rp-srs-good')?.addEventListener('click', () => grade('good'));
  modal.querySelector('#rp-srs-easy')?.addEventListener('click', () => grade('easy'));
  render();
}

function openKeyHeatmapModal() {
  const hist = Array.isArray(getSt().allTestHistoryList) ? (getSt().allTestHistoryList as Array<Record<string, unknown>>) : [];
  const latest = [...hist].reverse().find((r) => String(r.expectedText || r.passage || '') && String(r.typedText || r.transcript || ''));
  const heat = latest
    ? computeTypingKeyErrorHeatmap(String(latest.expectedText || latest.passage || ''), String(latest.typedText || latest.transcript || ''))
    : [];
  const errMap = new Map(heat.map((h) => [h.key, h.errors]));
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const kbdHtml = `<div class="rp-key-heatmap">${rows.map((r) =>
    `<div class="rp-kh-row">${r.split('').map((ch) => {
      const cnt = errMap.get(ch) || 0;
      const cls = cnt >= 4 ? 'is-hot' : (cnt > 0 ? 'is-warm' : '');
      return `<span class="rp-kh-key ${cls}" title="${cnt} errors">${ch.toUpperCase()}${cnt ? `<sub>${cnt}</sub>` : ''}</span>`;
    }).join('')}</div>`).join('')}</div>`;
  const html = heat.length === 0
    ? `${kbdHtml}<p class="rp-re-modal-note">Complete a typing or transcription passage in this session to highlight missed keys.</p>`
    : `${kbdHtml}<div style="margin-top:10px; font-size:12px;">Top missed keys: ${heat.map((h) => `<strong>${esc(h.key.toUpperCase())}</strong> (${h.errors})`).join(' · ')}</div>`;
  openSimpleModal('rp-key-heatmap-modal', 'Touch-Typing Diagnostics', 'QWERTY Key Error Heatmap', html, '', '560px');
}

function openSavedMcqsPrintModal() {
  const raw = typeof getWin().getCbtBookmarkedMcqs === 'function' ? getWin().getCbtBookmarkedMcqs!() : [];
  const items = raw.map((q) => ({
    question: String(q.qEn || q.q || q.question || ''),
    section: String(q.section || q.subject || ''),
    options: Array.isArray(q.options) ? q.options.map(String) : undefined,
    correctAnswer: String(q.correctAnswer || q.ans || ''),
    note: String(q.note || ''),
  }));
  const html = buildCbtBookmarkedQuestionsPrintHtml(items, String(getUser().name || 'Student'));
  const { modal } = openSimpleModal('rp-saved-mcqs-modal', 'A4 Revision Sheet', `Saved MCQs (${items.length})`, html, '<button type="button" class="btn btn-primary btn-sm" id="rp-sm-print">Print Sheet</button>', '760px');
  modal.querySelector('#rp-sm-print')?.addEventListener('click', () => window.print());
}

function openStreakCertificateModal() {
  const hist = Array.isArray(getSt().allTestHistoryList) ? (getSt().allTestHistoryList as Array<Record<string, unknown>>) : [];
  const latest = hist.slice(-10);
  const avgWpm = latest.length ? latest.reduce((s, r) => s + (Number(r.wpm ?? 0) || 0), 0) / latest.length : 0;
  const avgAcc = latest.length ? latest.reduce((s, r) => s + (Number(r.accuracy ?? 0) || 0), 0) / latest.length : 0;
  const days = new Set(hist.map((r) => String(r.date || r.createdAt || '').slice(0, 10)).filter(Boolean)).size;
  const html = buildStreakCertificatePrintHtml({
    studentName: String(getUser().name || 'Student'),
    batch: String(getUser().batch || 'RP Batch'),
    streakDays: days,
    avgWpm,
    avgAccuracy: avgAcc,
  });
  const { modal } = openSimpleModal('rp-cert-modal', 'Consistency Award', 'Monthly Streak Certificate', html, '<button type="button" class="btn btn-primary btn-sm" id="rp-cert-print">Print Certificate</button>', '720px');
  modal.querySelector('#rp-cert-print')?.addEventListener('click', () => window.print());
}

function playSoftTone(freq = 880, dur = 0.06) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
    window.setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch { /* ignore */ }
}

function openMetronomeModal() {
  let timerId = 0;
  const { modal, close } = openSimpleModal(
    'rp-metronome-modal',
    'Dictation Pace Coach',
    'Zero-Asset Rhythm Metronome',
    `<div style="display:flex; flex-direction:column; gap:10px; align-items:center;">
      <div style="display:flex; gap:6px; flex-wrap:wrap;">${[60, 80, 100, 120].map((b) => `<button type="button" class="btn btn-secondary btn-sm" data-bpm="${b}">${b} BPM</button>`).join('')}</div>
      <div class="mono-num" style="font-size:18px; font-weight:800;">Pace: <span id="rp-metro-bpm">80</span> BPM</div>
    </div>`,
    '<button type="button" class="btn btn-primary btn-sm" id="rp-metro-toggle">Start Click</button>',
    '420px',
  );
  let bpm = 80;
  const stop = () => { if (timerId) { window.clearInterval(timerId); timerId = 0; } };
  const btn = modal.querySelector('#rp-metro-toggle') as HTMLButtonElement | null;
  modal.querySelectorAll('[data-bpm]').forEach((b) => {
    b.addEventListener('click', () => {
      bpm = Number((b as HTMLElement).getAttribute('data-bpm') || 80);
      const lbl = modal.querySelector('#rp-metro-bpm');
      if (lbl) lbl.textContent = String(bpm);
      if (timerId) { stop(); timerId = window.setInterval(() => playSoftTone(920, 0.04), computeMetronomeIntervalMs(bpm)); }
    });
  });
  btn?.addEventListener('click', () => {
    if (timerId) { stop(); btn.textContent = 'Start Click'; }
    else { playSoftTone(920, 0.04); timerId = window.setInterval(() => playSoftTone(920, 0.04), computeMetronomeIntervalMs(bpm)); btn.textContent = 'Stop'; }
  });
  modal.querySelector('.rp-re-modal-close')?.addEventListener('click', () => { stop(); close(); });
}

function openExamLockTimerModal() {
  let rem = 600;
  let tid = 0;
  const { modal } = openSimpleModal(
    'rp-exam-timer-modal',
    'Simulated Focus Clock',
    'Timed Practice Lock-In',
    `<div style="text-align:center;">
      <div style="display:flex; gap:6px; justify-content:center; margin-bottom:10px;">
        ${[10, 15, 30].map((m) => `<button type="button" class="btn btn-secondary btn-sm" data-mins="${m}">${m} min</button>`).join('')}
      </div>
      <div id="rp-et-clock" class="mono-num" style="font-size:32px; font-weight:800;">10:00</div>
    </div>`,
    '<button type="button" class="btn btn-primary btn-sm" id="rp-et-start">Start Timer</button>',
    '400px',
  );
  const clk = modal.querySelector('#rp-et-clock');
  const draw = () => {
    if (!clk) return;
    clk.textContent = `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
  };
  modal.querySelectorAll('[data-mins]').forEach((b) => b.addEventListener('click', () => {
    if (tid) { window.clearInterval(tid); tid = 0; }
    rem = Number((b as HTMLElement).getAttribute('data-mins') || 10) * 60;
    draw();
  }));
  modal.querySelector('#rp-et-start')?.addEventListener('click', () => {
    if (tid) { window.clearInterval(tid); tid = 0; return; }
    tid = window.setInterval(() => {
      if (!document.body.contains(modal)) { window.clearInterval(tid); return; }
      rem = Math.max(0, rem - 1);
      draw();
      if (rem === 300 || rem === 60) playSoftTone(660, 0.14);
      if (rem === 0) { window.clearInterval(tid); tid = 0; playSoftTone(880, 0.3); toast('Timed exam session complete!', 'success'); }
    }, 1000);
  });
}

function syncAudioSpeedPresetStrip() {
  const host = document.getElementById('rp-dictation-speed-voice-controls');
  if (!host || host.querySelector('.rp-speed-preset-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'rp-speed-preset-bar';
  const saved = Number(window.localStorage.getItem(AUDIO_SPEED_KEY) || 1) || 1;
  [0.75, 0.9, 1.0, 1.15, 1.25].forEach((rate) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn btn-outline btn-sm${Math.abs(rate - saved) < 0.02 ? ' active' : ''}`;
    b.textContent = `${rate}×`;
    b.addEventListener('click', () => {
      try { window.localStorage.setItem(AUDIO_SPEED_KEY, String(rate)); } catch { /* ignore */ }
      ['stenoshala-dictation-audio', 'universal-audio-player', 'active-audio-exam-player'].forEach((id) => {
        const a = document.getElementById(id) as HTMLAudioElement | null;
        if (a) a.playbackRate = rate;
      });
      bar.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
      toast(`Dictation speed set to ${rate}×`, 'info');
    });
    bar.appendChild(b);
  });
  host.appendChild(bar);
}

function syncDynamicTitle() {
  const active = document.querySelector('.view-section.active, .tab-content.active') as HTMLElement | null;
  const tabName = active?.getAttribute('data-tab-title') || active?.id?.replace(/^view-|^tab-/, '') || '';
  if (!tabName) return;
  const pretty = tabName.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const next = `${pretty} | RP Skill · Ranjan Pathshala`;
  if (document.title !== next && pretty.length < 40) document.title = next;
}

export function initMasterOpsPack() {
  const w = getWin();
  if (w.__rpMasterOpsBound) return;
  w.__rpMasterOpsBound = true;

  // Restore accessibility preferences & prune stale drafts (>30d)
  try {
    pruneStaleLocalStorageEntries(window.localStorage);
    if (window.localStorage.getItem(FOCUS_KEY) === '1') document.body.classList.add('rp-focus-mode');
    if (window.localStorage.getItem(CB_DIFF_KEY) === '1') document.documentElement.setAttribute('data-rp-cb-diff', '1');
    if (window.localStorage.getItem(DYSLEXIC_KEY) === '1') document.documentElement.setAttribute('data-rp-dyslexic', '1');
  } catch { /* ignore */ }

  // Cross-tab logout sync
  window.addEventListener('storage', (ev) => {
    if (ev.key === 'steno_user' && !ev.newValue && ev.oldValue) {
      toast('Signed out in another tab.', 'info');
      if (typeof w.handleLogout === 'function') w.handleLogout();
      else window.location.reload();
    }
  });

  // Global keyboard shortcuts
  document.addEventListener('keydown', (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName || '';
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    if (ev.altKey && ev.key.toLowerCase() === 'f') {
      ev.preventDefault();
      toggleFocusMode();
    } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k' && isStaffRole()) {
      ev.preventDefault();
      openCommandPalette();
    } else if (!typing && ev.shiftKey && ev.key === '?') {
      ev.preventDefault();
      openShortcutsModal();
    }
  });

  const runSync = () => {
    syncAdminExtras();
    syncStudentDashboardExtras();
    syncAudioSpeedPresetStrip();
    syncDynamicTitle();
  };
  document.addEventListener('click', () => window.setTimeout(runSync, 280), { passive: true });
  window.addEventListener('hashchange', () => window.setTimeout(runSync, 250), { passive: true });
  window.setTimeout(runSync, 1200);
  window.setTimeout(runSync, 2800);
}
