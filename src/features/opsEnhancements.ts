/**
 * Online Operations Enhancements Controller:
 * - Periodic Student Progress Emails (Weekly / Monthly / Quarterly / Half-Yearly / Yearly) + Email Queue
 * - Google Sheet Row-Limit, Backend Schema Version Sync & Email Quota Health Monitor
 * - Real Server-Side Media Link Health Checker
 * - Office / WFH Shift Handover Notes
 * - Shorthand Pad Review Keyboard Shortcuts (A/R/N) & Quick Remarks
 * - Offline Submission Retry Queue Banner
 * - Email OTP Resend Cooldown Helper
 * - Exports pure helpers on window for existing JS modules
 */
import { escapeHtmlText as escapeHtml } from '../utils/htmlSafe';
import { buildCourierTrackingUrl, findDuplicatePaymentRefs } from '../utils/bookShipping';
import { checkSelfConflictAction } from '../utils/selfConflictGuard';
import {
  readOfflineSubmissionQueue,
  enqueueOfflineSubmission,
  removeOfflineSubmission,
  markOfflineSubmissionFailed,
} from '../utils/offlineDraftQueue';
import {
  summarizeMistakePatterns,
  evaluateKeyboardReadiness,
  SHORTHAND_QUICK_REMARKS,
} from '../utils/examOpsUpgrades';
import {
  PERIODIC_REPORT_SPECS,
  evaluatePeriodicEmailPlan,
} from '../utils/periodicReports';
import {
  EXPECTED_BACKEND_SCHEMA_VERSION,
} from './apiAndCore';

declare global {
  interface Window {
    callApi?: (action: string, payload?: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<Record<string, unknown>>;
    showToast?: (msg: string) => void;
    loadPeriodicEmailSettingsUI?: (force?: boolean) => Promise<void>;
    savePeriodicEmailSettingsUI?: () => Promise<void>;
    queuePeriodicReportsNow?: (period: string) => Promise<void>;
    processEmailQueueBatchNow?: () => Promise<void>;
    loadSheetHealthMonitorUI?: () => Promise<void>;
    runServerMediaLinkHealthCheckUI?: () => Promise<void>;
    loadShiftHandoverNotesUI?: () => Promise<void>;
    saveShiftHandoverNoteUI?: () => Promise<void>;
    startEmailOtpCooldown?: (buttonId: string, seconds?: number) => void;
    flushOfflineSubmissionQueue?: () => Promise<void>;
    enqueueOfflineSubmissionForRetry?: (action: string, label: string, payload: Record<string, unknown>, errMsg?: string) => void;
    buildCourierTrackingUrl?: typeof buildCourierTrackingUrl;
    findDuplicatePaymentRefs?: typeof findDuplicatePaymentRefs;
    checkSelfConflictAction?: typeof checkSelfConflictAction;
    summarizeMistakePatterns?: typeof summarizeMistakePatterns;
    evaluateKeyboardReadiness?: typeof evaluateKeyboardReadiness;
    SHORTHAND_QUICK_REMARKS?: string[];
    __rpOpsEnhancementsMounted?: boolean;
  }
}

function toast(msg: string): void {
  if (typeof window.showToast === 'function') window.showToast(msg);
}

async function callBackend(action: string, payload: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  if (typeof window.callApi !== 'function') {
    return { success: false, message: 'API bridge not ready yet.' };
  }
  try {
    return (await window.callApi(action, payload)) || { success: false, message: 'Empty response.' };
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// 1. Periodic Student Progress Emails (Weekly/Monthly/Quarterly/Half-Yearly/Yearly)
// ---------------------------------------------------------------------------
function renderEmailQueueMetrics(q: Record<string, unknown> | undefined): void {
  const box = document.getElementById('admin-email-queue-metrics');
  if (!box || !q) return;
  const remaining = Number(q.remainingDailyQuota ?? -1);
  const quotaText = remaining >= 0 ? `${remaining} left today` : 'Unavailable';
  const bp = (q.byPriority || {}) as Record<string, number>;
  const pendingTotal = Number(q.pending || 0);
  const reserveEl = document.getElementById('periodic-email-reserve-input') as HTMLInputElement | null;
  const reserve = Math.max(5, Math.min(200, Number(reserveEl?.value || 25) || 25));
  const plan = evaluatePeriodicEmailPlan(pendingTotal, Math.max(0, remaining), reserve);
  const hint = remaining >= 0 && pendingTotal > 0
    ? ` &middot; <span style="font-size:11px; color:#0284c7;">Sendable now: <strong>${plan.canSendNow}</strong> (reserved ${plan.reservedForCritical} for OTP)</span>`
    : '';
  box.innerHTML = `
    <span>MailApp Quota: <strong style="color:${remaining >= 0 && remaining <= reserve ? '#dc2626' : '#059669'};">${escapeHtml(quotaText)}</strong></span>
    &middot; <span>Pending: <strong>${pendingTotal}</strong></span>
    <span style="font-size:11px; color:var(--text-muted);">(OTP: ${Number(bp.otp || 0)}, Pay: ${Number(bp.payment || 0)}, Ship: ${Number(bp.shipping || 0)}, Reports: ${Number(bp.periodic_report || 0)})</span>
    &middot; <span>Sent: <strong style="color:#059669;">${Number(q.sent || 0)}</strong></span>
    &middot; <span>Failed: <strong style="color:${Number(q.failed || 0) > 0 ? '#dc2626' : 'var(--text-muted)'};">${Number(q.failed || 0)}</strong></span>${hint}
  `;
}

export async function loadPeriodicEmailSettingsUI(): Promise<void> {
  const statusEl = document.getElementById('admin-periodic-email-status-msg');
  if (statusEl) statusEl.textContent = 'Loading periodic email schedule & queue...';
  const res = await callBackend('getPeriodicEmailSettings');
  if (!res.success) {
    if (statusEl) statusEl.textContent = String(res.message || 'Failed to load periodic email settings.');
    return;
  }
  const cfg = (res.config || {}) as Record<string, unknown>;
  for (const p of ['weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly']) {
    const chk = document.getElementById(`periodic-email-${p}-chk`) as HTMLInputElement | null;
    if (chk) chk.checked = Boolean(cfg[p]);
  }
  const reserveEl = document.getElementById('periodic-email-reserve-input') as HTMLInputElement | null;
  if (reserveEl && cfg.criticalReserve !== undefined) {
    reserveEl.value = String(cfg.criticalReserve);
  }
  renderEmailQueueMetrics((res.queueStatus || {}) as Record<string, unknown>);
  if (statusEl) statusEl.textContent = 'Loaded latest schedule & EMAIL_QUEUE status.';
}

export async function savePeriodicEmailSettingsUI(): Promise<void> {
  const statusEl = document.getElementById('admin-periodic-email-status-msg');
  const config: Record<string, unknown> = {};
  for (const p of ['weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly']) {
    const chk = document.getElementById(`periodic-email-${p}-chk`) as HTMLInputElement | null;
    config[p] = Boolean(chk?.checked);
  }
  const reserveEl = document.getElementById('periodic-email-reserve-input') as HTMLInputElement | null;
  config.criticalReserve = Math.max(5, Math.min(200, Number(reserveEl?.value || 25) || 25));

  const res = await callBackend('savePeriodicEmailSettings', { config });
  const msg = String(res.message || (res.success ? 'Saved.' : 'Save failed.'));
  if (statusEl) statusEl.textContent = msg;
  toast(res.success ? `✅ ${msg}` : `⚠️ ${msg}`);
}

export async function queuePeriodicReportsNow(period: string): Promise<void> {
  const statusEl = document.getElementById('admin-periodic-email-status-msg');
  const spec = PERIODIC_REPORT_SPECS[period as keyof typeof PERIODIC_REPORT_SPECS];
  const label = spec ? spec.shortLabel : period;
  if (statusEl) statusEl.textContent = `Queueing ${label} progress reports...`;
  const res = await callBackend('queuePeriodicStudentReports', { period });
  const msg = String(res.message || (res.success ? 'Queued.' : 'Queue failed.'));
  if (statusEl) statusEl.textContent = msg;
  toast(res.success ? `📨 ${msg}` : `⚠️ ${msg}`);
  if (res.success) await loadPeriodicEmailSettingsUI();
}

export async function processEmailQueueBatchNow(): Promise<void> {
  const statusEl = document.getElementById('admin-periodic-email-status-msg');
  if (statusEl) statusEl.textContent = 'Processing queued emails (OTP/payment/shipping first)...';
  const res = await callBackend('processEmailQueueBatch', { maxBatch: 25 });
  const msg = String(res.message || (res.success ? 'Batch processed.' : 'Failed.'));
  if (statusEl) statusEl.textContent = msg;
  toast(res.success ? `✅ ${msg}` : `⚠️ ${msg}`);
  if (res.success) await loadPeriodicEmailSettingsUI();
}

// ---------------------------------------------------------------------------
// 2. Google Sheet Row-Limit, Backend Schema Version Sync & Email Quota Monitor
// ---------------------------------------------------------------------------
export async function loadSheetHealthMonitorUI(): Promise<void> {
  const out = document.getElementById('as-sheet-health-output');
  if (out) out.textContent = 'Checking live Google Sheets row counts & backend version...';
  const res = await callBackend('getSheetHealthStats');
  if (!out) return;
  if (!res.success) {
    out.innerHTML = `<span style="color:#dc2626; font-weight:700;">${escapeHtml(res.message || 'Health check failed.')}</span>`;
    return;
  }
  const backendVer = String(res.backendSchemaVersion || 'unknown');
  const mismatch = backendVer !== EXPECTED_BACKEND_SCHEMA_VERSION;
  const pct = Number(res.cellUsagePct || 0);
  const pctColor = pct >= 80 ? '#dc2626' : pct >= 50 ? '#d97706' : '#059669';
  const tables = Array.isArray(res.tables) ? (res.tables as Array<Record<string, unknown>>) : [];
  const rowsHtml = tables
    .map(
      (t) => `
      <tr>
        <td style="padding:4px 8px; border-bottom:1px solid var(--border); font-weight:700;">${escapeHtml(t.name)}</td>
        <td style="padding:4px 8px; border-bottom:1px solid var(--border); text-align:right;">${Number(t.rows || 0).toLocaleString('en-IN')}</td>
        <td style="padding:4px 8px; border-bottom:1px solid var(--border); text-align:right;">${Number(t.cols || 0)}</td>
        <td style="padding:4px 8px; border-bottom:1px solid var(--border); text-align:right;">${Number(t.cells || 0).toLocaleString('en-IN')}</td>
      </tr>`,
    )
    .join('');

  const totalSheetsCount = Number(res.totalSheets || tables.length || 0);
  out.innerHTML = `
    <div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center; margin-bottom:8px;">
      <span>Schema Sync: <strong style="color:${mismatch ? '#dc2626' : '#059669'};">${mismatch ? `MISMATCH (GAS ${escapeHtml(backendVer)} vs FE ${escapeHtml(EXPECTED_BACKEND_SCHEMA_VERSION)})` : `SYNCED (${escapeHtml(backendVer)})`}</strong></span>
      &middot; <span>Sheets: <strong>${totalSheetsCount}</strong></span>
      &middot; <span>Cells Used: <strong style="color:${pctColor};">${Number(res.totalCellsUsed || 0).toLocaleString('en-IN')} / 10,000,000 (${pct}%)</strong></span>
      &middot; <span>Email Quota Left: <strong>${Number(res.remainingDailyEmailQuota ?? -1)}</strong></span>
    </div>
    ${mismatch ? `<div style="margin-bottom:8px; padding:7px 10px; border-radius:8px; background:rgba(220,38,38,0.1); border:1px solid rgba(220,38,38,0.3); color:#b91c1c; font-weight:700;">⚠️ Deploy the latest backend/Code.gs Web App version in Google Apps Script so all new actions work properly.</div>` : ''}
    <div style="max-height:280px; overflow:auto; border:1px solid var(--border); border-radius:8px; background:var(--surface);">
      <table style="width:100%; border-collapse:collapse; font-size:11.5px;">
        <thead><tr style="background:var(--background); text-align:left; position:sticky; top:0; z-index:1;">
          <th style="padding:5px 8px;">Sheet</th>
          <th style="padding:5px 8px; text-align:right;">Rows</th>
          <th style="padding:5px 8px; text-align:right;">Cols</th>
          <th style="padding:5px 8px; text-align:right;">Cells</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 3. Real Server-Side Media Link Health Checker (replaces broken no-cors check)
// ---------------------------------------------------------------------------
export async function runServerMediaLinkHealthCheckUI(): Promise<void> {
  const out = document.getElementById('as-server-link-check-output');
  if (out) out.textContent = 'Running real server-side HTTP check via Apps Script UrlFetchApp...';
  const res = await callBackend('checkMediaLinksHealth', { limit: 20 });
  if (!out) return;
  if (!res.success) {
    out.innerHTML = `<span style="color:#dc2626; font-weight:700;">${escapeHtml(res.message || 'Server link check failed.')}</span>`;
    return;
  }
  const list = Array.isArray(res.results) ? (res.results as Array<Record<string, unknown>>) : [];
  const broken = Number(res.brokenCount || 0);
  const itemsHtml = list
    .map((r) => {
      const ok = Boolean(r.ok);
      return `<div style="padding:4px 0; border-bottom:1px dashed var(--border); display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap;">
        <span style="font-weight:700; color:${ok ? '#059669' : '#dc2626'};">${ok ? '✅' : '❌'} ${escapeHtml(r.title)}</span>
        <span style="color:var(--text-muted);">${escapeHtml(r.statusCode || 'ERR')} — ${escapeHtml(r.note)}</span>
      </div>`;
    })
    .join('');
  out.innerHTML = `
    <div style="border:1px solid var(--border); border-radius:8px; padding:8px 10px; background:var(--surface);">
      <div style="font-weight:800; margin-bottom:4px;">Checked ${Number(res.checked || 0)} links &middot; Broken/Private: <span style="color:${broken > 0 ? '#dc2626' : '#059669'};">${broken}</span></div>
      ${itemsHtml || '<div style="color:var(--text-muted);">No HTTP material links found to check.</div>'}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 4. Office / WFH Shift Handover Notes
// ---------------------------------------------------------------------------
export async function loadShiftHandoverNotesUI(): Promise<void> {
  const listEl = document.getElementById('staff-handover-notes-list');
  if (!listEl) return;
  listEl.innerHTML = '<div style="font-size:11.5px; color:var(--text-muted);">Loading handover notes...</div>';
  const res = await callBackend('getShiftHandoverNotes');
  if (!res.success) {
    listEl.innerHTML = `<div style="font-size:11.5px; color:#dc2626;">${escapeHtml(res.message || 'Unable to load notes.')}</div>`;
    return;
  }
  const notes = Array.isArray(res.notes) ? (res.notes as Array<Record<string, unknown>>) : [];
  if (!notes.length) {
    listEl.innerHTML = '<div style="font-size:11.5px; color:var(--text-muted);">No shift handover notes yet.</div>';
    return;
  }
  listEl.innerHTML = notes
    .map(
      (n) => `
      <div style="background:var(--surface); border:1px solid var(--border); border-radius:8px; padding:8px 10px; font-size:12px;">
        <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; margin-bottom:3px;">
          <strong>${escapeHtml(n.authorName)} <span style="font-size:10.5px; color:#7c3aed;">(${escapeHtml(n.workMode)})</span></strong>
          <span style="font-size:11px; color:var(--text-muted);">${escapeHtml(String(n.createdAt || '').slice(0, 16).replace('T', ' '))}</span>
        </div>
        ${n.pendingItems && n.pendingItems !== '-' ? `<div style="font-size:11.5px; color:#b45309; font-weight:700;">Pending: ${escapeHtml(n.pendingItems)}</div>` : ''}
        <div style="color:var(--text-main);">${escapeHtml(n.notes)}</div>
      </div>`,
    )
    .join('');
}

export async function saveShiftHandoverNoteUI(): Promise<void> {
  const pendEl = document.getElementById('staff-handover-pending-input') as HTMLInputElement | null;
  const noteEl = document.getElementById('staff-handover-notes-input') as HTMLInputElement | null;
  const modeEl = document.getElementById('staff-shift-mode') as HTMLSelectElement | null;
  const pendingItems = String(pendEl?.value || '').trim();
  const notes = String(noteEl?.value || '').trim();
  if (!pendingItems && !notes) {
    toast('⚠️ Enter pending items or a handover note first.');
    return;
  }
  const res = await callBackend('saveShiftHandoverNote', {
    pendingItems,
    notes,
    workMode: modeEl?.value || 'WFH',
  });
  if (res.success) {
    if (pendEl) pendEl.value = '';
    if (noteEl) noteEl.value = '';
    toast('✅ Shift handover note saved.');
    await loadShiftHandoverNotesUI();
  } else {
    toast(`⚠️ ${String(res.message || 'Could not save handover note.')}`);
  }
}

// ---------------------------------------------------------------------------
// 5. Email Verification Resend Cooldown Helper
// ---------------------------------------------------------------------------
const _otpCooldownTimers = new Map<string, number>();

export function startEmailOtpCooldown(buttonId: string, seconds = 60): void {
  const btn = document.getElementById(buttonId) as HTMLButtonElement | null;
  if (!btn) return;
  const prev = _otpCooldownTimers.get(buttonId);
  if (prev) window.clearInterval(prev);

  const originalHtml = btn.dataset.origHtml || btn.innerHTML;
  btn.dataset.origHtml = originalHtml;
  let left = Math.max(5, Math.floor(seconds));
  btn.disabled = true;
  btn.textContent = `Resend OTP in ${left}s`;

  const id = window.setInterval(() => {
    left -= 1;
    if (left <= 0) {
      window.clearInterval(id);
      _otpCooldownTimers.delete(buttonId);
      btn.disabled = false;
      btn.innerHTML = originalHtml;
    } else {
      btn.textContent = `Resend OTP in ${left}s`;
    }
  }, 1000);
  _otpCooldownTimers.set(buttonId, id);
}

// ---------------------------------------------------------------------------
// 6. Offline Submission Draft Retry Queue Banner
// ---------------------------------------------------------------------------
function renderOfflineQueueBanner(): void {
  if (typeof document === 'undefined') return;
  const items = readOfflineSubmissionQueue(window.localStorage);
  let banner = document.getElementById('rp-offline-queue-banner');
  if (!items.length) {
    if (banner) banner.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'rp-offline-queue-banner';
    banner.style.cssText =
      'position:fixed;bottom:14px;left:14px;z-index:9998;background:#0f172a;color:#fff;padding:10px 14px;border-radius:10px;border:1px solid #38bdf8;font-size:12px;display:flex;align-items:center;gap:10px;box-shadow:0 8px 24px rgba(0,0,0,0.3);max-width:92vw;';
    document.body.appendChild(banner);
  }
  banner.innerHTML = `
    <span><strong>${items.length}</strong> test submission${items.length > 1 ? 's' : ''} pending sync</span>
    <button type="button" style="background:#0284c7;color:#fff;border:none;border-radius:6px;padding:4px 10px;font-weight:700;cursor:pointer;font-size:11.5px;" onclick="window.flushOfflineSubmissionQueue && window.flushOfflineSubmissionQueue()">Retry Sync</button>
  `;
}

export function enqueueOfflineSubmissionForRetry(
  action: string,
  label: string,
  payload: Record<string, unknown>,
  errMsg = 'Network timeout',
): void {
  enqueueOfflineSubmission(window.localStorage, { action, label, payload, lastError: errMsg });
  renderOfflineQueueBanner();
}

export async function flushOfflineSubmissionQueue(): Promise<void> {
  const items = readOfflineSubmissionQueue(window.localStorage);
  if (!items.length) return;
  let synced = 0;
  for (const item of items) {
    const res = await callBackend(item.action, item.payload);
    if (res.success) {
      removeOfflineSubmission(window.localStorage, item.queueId);
      synced += 1;
    } else {
      markOfflineSubmissionFailed(window.localStorage, item.queueId, String(res.message || 'Retry failed'));
    }
  }
  renderOfflineQueueBanner();
  if (synced > 0) toast(`✅ Synced ${synced} saved offline submission${synced > 1 ? 's' : ''}!`);
}

// ---------------------------------------------------------------------------
// 7. Shorthand Pad Review Keyboard Shortcuts (A = Approve, R = Redo, N = Next)
// ---------------------------------------------------------------------------
function bindShorthandReviewShortcuts(): void {
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const modal = document.getElementById('shorthand-pad-review-modal');
    if (!modal || modal.style.display === 'none' || !modal.classList.contains('active')) return;
    const key = e.key.toLowerCase();
    if (key === 'a') {
      const approveBtn = modal.querySelector('[data-shortcut="approve"]') as HTMLButtonElement | null;
      if (approveBtn) { e.preventDefault(); approveBtn.click(); }
    } else if (key === 'r') {
      const redoBtn = modal.querySelector('[data-shortcut="redo"]') as HTMLButtonElement | null;
      if (redoBtn) { e.preventDefault(); redoBtn.click(); }
    } else if (key === 'n') {
      const nextBtn = modal.querySelector('[data-shortcut="next"]') as HTMLButtonElement | null;
      if (nextBtn) { e.preventDefault(); nextBtn.click(); }
    }
  });
}

export function initOpsEnhancements(): void {
  if (typeof window === 'undefined' || window.__rpOpsEnhancementsMounted) return;
  window.__rpOpsEnhancementsMounted = true;

  window.loadPeriodicEmailSettingsUI = loadPeriodicEmailSettingsUI;
  window.savePeriodicEmailSettingsUI = savePeriodicEmailSettingsUI;
  window.queuePeriodicReportsNow = queuePeriodicReportsNow;
  window.processEmailQueueBatchNow = processEmailQueueBatchNow;
  window.loadSheetHealthMonitorUI = loadSheetHealthMonitorUI;
  window.runServerMediaLinkHealthCheckUI = runServerMediaLinkHealthCheckUI;
  window.loadShiftHandoverNotesUI = loadShiftHandoverNotesUI;
  window.saveShiftHandoverNoteUI = saveShiftHandoverNoteUI;
  window.startEmailOtpCooldown = startEmailOtpCooldown;
  window.flushOfflineSubmissionQueue = flushOfflineSubmissionQueue;
  window.enqueueOfflineSubmissionForRetry = enqueueOfflineSubmissionForRetry;
  window.buildCourierTrackingUrl = buildCourierTrackingUrl;
  window.findDuplicatePaymentRefs = findDuplicatePaymentRefs;
  window.checkSelfConflictAction = checkSelfConflictAction;
  window.summarizeMistakePatterns = summarizeMistakePatterns;
  window.evaluateKeyboardReadiness = evaluateKeyboardReadiness;
  window.SHORTHAND_QUICK_REMARKS = SHORTHAND_QUICK_REMARKS;

  bindShorthandReviewShortcuts();
  renderOfflineQueueBanner();
  window.addEventListener('online', () => {
    void flushOfflineSubmissionQueue();
  });
}
