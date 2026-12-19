/**
 * RP Skill & Ranjan Pathshala — Admin Power Suite (24 Modules)
 * Implements all requested Admin Panel improvements EXCEPT #3 (Quiet Hours).
 * Uses existing CSS design tokens (--surface, --background, --border, --primary, --secondary, --text-muted).
 * Strictly zero window.alert / window.open, full HTML escaping, modular localStorage persistence.
 */

import { esc, toast, safeCsvCell as csvCell } from './suiteShared.js';

const LS_PREFIX = 'rp_admin_suite_v1_';
const KEYS = {
  alertLogs: `${LS_PREFIX}alert_logs`,
  userOptOuts: `${LS_PREFIX}user_opt_outs`,
  maintenanceWindows: `${LS_PREFIX}maintenance_windows`,
  approvalQueue: `${LS_PREFIX}approval_queue`,
  materialVersions: `${LS_PREFIX}material_versions`,
  attendanceOverrides: `${LS_PREFIX}attendance_overrides`,
  lowStockRule: `${LS_PREFIX}low_stock_rule`,
  courierTracking: `${LS_PREFIX}courier_tracking`,
  refundSla: `${LS_PREFIX}refund_sla`,
  ticketSla: `${LS_PREFIX}ticket_sla`,
  cannedReplies: `${LS_PREFIX}canned_replies`,
  execSnapshotCfg: `${LS_PREFIX}exec_snapshot_cfg`,
  trashBin: `${LS_PREFIX}trash_bin`,
  emailQuota: `${LS_PREFIX}email_quota`,
  roleTemplates: `${LS_PREFIX}role_templates`,
  batchTransfers: `${LS_PREFIX}batch_transfers`,
  couponTracker: `${LS_PREFIX}coupon_tracker`,
  seatWaitlist: `${LS_PREFIX}seat_waitlist`,
  csvImportLog: `${LS_PREFIX}csv_import_log`,
  adminSessions: `${LS_PREFIX}admin_sessions`,
  abBanners: `${LS_PREFIX}ab_banners`,
  mediaLinkAudit: `${LS_PREFIX}media_link_audit`,
  dripRules: `${LS_PREFIX}drip_rules`,
  feeCadence: `${LS_PREFIX}fee_cadence`,
  twoPersonApprovals: `${LS_PREFIX}two_person_approvals`,
  auditDiffs: `${LS_PREFIX}audit_diffs`,
  proctorDecisions: `${LS_PREFIX}proctor_decisions`,
  archivePolicy: `${LS_PREFIX}archive_policy`,
  i18nCopy: `${LS_PREFIX}i18n_copy`,
  holidayCalendar: `${LS_PREFIX}holiday_calendar`,
  sandboxMode: `${LS_PREFIX}sandbox_mode`
};

const GAS_DAILY_EMAIL_LIMIT = 1500;
const TRASH_RETENTION_DAYS = 30;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

let _suiteCloudSyncTimer = null;
let _suiteCloudHydrated = false;

function collectSuiteCloudSnapshot() {
  const snap = {};
  Object.values(KEYS).forEach((k) => {
    try {
      const raw = localStorage.getItem(k);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (parsed !== null && parsed !== undefined) snap[k] = parsed;
      }
    } catch {}
  });
  return snap;
}

function scheduleAdminSuiteCloudSync() {
  if (typeof window === 'undefined' || typeof window.apiCall !== 'function') return;
  const role = getCurrentRole();
  if (role !== 'admin' && role !== 'superadmin') return;
  clearTimeout(_suiteCloudSyncTimer);
  _suiteCloudSyncTimer = setTimeout(() => {
    try {
      const prefs = collectSuiteCloudSnapshot();
      const serialized = JSON.stringify(prefs);
      if (serialized.length <= 45000) {
        window.apiCall('saveAdminSuitePrefs', { prefs }, true).catch(() => {});
      }
    } catch {}
  }, 1200);
}

async function hydrateAdminSuitePrefsFromCloud() {
  if (_suiteCloudHydrated || typeof window === 'undefined' || typeof window.apiCall !== 'function') return;
  const role = getCurrentRole();
  if (role !== 'admin' && role !== 'superadmin') return;
  _suiteCloudHydrated = true;
  try {
    const res = await window.apiCall('getAdminSuitePrefs', {}, true);
    if (res && res.success && res.prefs && typeof res.prefs === 'object') {
      const validSet = new Set(Object.values(KEYS));
      let changed = false;
      Object.entries(res.prefs).forEach(([k, v]) => {
        if (validSet.has(k) && v !== undefined) {
          localStorage.setItem(k, JSON.stringify(v));
          changed = true;
        }
      });
      if (changed && document.getElementById('admin-power-suite-mount')) {
        window.renderAdminPowerSuite();
      }
    }
  } catch {}
}

window.hydrateAdminSuitePrefsFromCloud = hydrateAdminSuitePrefsFromCloud;

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    scheduleAdminSuiteCloudSync();
  } catch {}
}

function getCurrentRole() {
  return String(window.portalState?.currentUser?.role || '').trim().toLowerCase();
}

function getAdminData() {
  return window.portalState?.adminData || {};
}

function getAllUsers() {
  const adm = getAdminData();
  const list = adm.users || adm.allUsers || window.portalState?.allUsersList || [];
  return Array.isArray(list) ? list : [];
}

function getAllMaterials() {
  const adm = getAdminData();
  const glob = window.portalState?.globalData || {};
  const list = adm.materials || adm.allMaterials || glob.materials || [];
  return Array.isArray(list) ? list : [];
}

function getAllHistory() {
  const adm = getAdminData();
  const list = adm.history || adm.allHistory || window.portalState?.allTestHistoryList || [];
  return Array.isArray(list) ? list : [];
}

function getAllFeedback() {
  const adm = getAdminData();
  const list = adm.feedbacks || adm.feedback || adm.allFeedback || [];
  return Array.isArray(list) ? list : [];
}

function getAllBookOrders() {
  const adm = getAdminData();
  const list = adm.bookOrders || adm.orders || window.portalState?.adminBookOrders || [];
  return Array.isArray(list) ? list : [];
}

function getAllBooks() {
  const adm = getAdminData();
  const glob = window.portalState?.globalData || {};
  const list = adm.books || glob.books || window.portalState?.bookStoreCatalog || [];
  return Array.isArray(list) ? list : [];
}

function getAllFees() {
  const adm = getAdminData();
  const list = adm.feeLedger || adm.fees || [];
  return Array.isArray(list) ? list : [];
}

function getAllLiveTests() {
  if (typeof window.getScheduledLiveTestsList === 'function') {
    const r = window.getScheduledLiveTestsList();
    if (Array.isArray(r)) return r;
  }
  const adm = getAdminData();
  return Array.isArray(adm.liveTests) ? adm.liveTests : [];
}

function fmtDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return esc(d);
  return dt.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function daysBetween(fromVal, toMs = Date.now()) {
  if (!fromVal) return null;
  const t = new Date(fromVal).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((toMs - t) / 86400000));
}

function downloadBlob(filename, content, mime = 'text/plain;charset=utf-8') {
  try {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast(`Downloaded ${filename}`);
  } catch {
    toast('Could not download file.');
  }
}

// ---------------------------------------------------------------------------
// Default seed data helpers (derived cleanly from live state + persisted ops)
// ---------------------------------------------------------------------------
function getDefaultCannedReplies() {
  return [
    {
      id: 'tpl_fee_pending',
      title: 'Fee Receipt Verification Pending',
      category: 'Fees',
      body: 'Thank you for submitting your payment proof. Our accounts team verifies UPI receipts within 12–24 business hours. You will receive an email confirmation once approved.'
    },
    {
      id: 'tpl_outline_tip',
      title: 'Shorthand Outline Feedback Tip',
      category: 'Outlines',
      body: 'Good attempt! Keep strokes light/heavy distinct and practice difficult phrases 10 times before attempting the full passage at target WPM.'
    },
    {
      id: 'tpl_audio_issue',
      title: 'Audio Playback Troubleshooting',
      category: 'Technical',
      body: 'Please clear cached site data, verify your connection, and try lowering the audio pitch/boost to defaults. If using YouTube audio, note speed caps at 2.0x.'
    },
    {
      id: 'tpl_batch_renewal',
      title: 'Batch Validity Extension / Renewal',
      category: 'Batches',
      body: 'Your batch access expires shortly. Visit the Buy Plans tab to renew with your preferred billing cycle or installment option.'
    }
  ];
}

function getDefaultRoleTemplates() {
  return {
    content_editor: {
      label: 'Content Editor',
      perms: ['content', 'livetests', 'evaluation', 'outline-replies']
    },
    fee_accountant: {
      label: 'Fee & Store Manager',
      perms: ['fees', 'books', 'users']
    },
    batch_support: {
      label: 'Batch Support Lead',
      perms: ['attendance-matrix', 'batch-discussion', 'feedback-admin', 'leaderboard', 'outline-replies']
    },
    full_admin: {
      label: 'Full Operations Admin',
      perms: [
        'content', 'livetests', 'books', 'evaluation', 'users', 'fees',
        'attendance-matrix', 'leaderboard', 'batch-discussion', 'outline-replies',
        'feedback-admin', 'scheduled-alerts', 'banner', 'subtabs', 'logs',
        'enterprise-ops', 'power-suite'
      ]
    }
  };
}

let activeSuiteSection = 'students';

const SUITE_SECTION_ALIASES = {
  'students': 'students',
  'students-access': 'students',
  'growth-ops': 'students',
  'content-money': 'content-money',
  'content-commerce': 'content-money',
  'ops-v2': 'content-money',
  'helpdesk-safety': 'helpdesk-safety',
  'support-gov': 'helpdesk-safety',
  'alerts-ops': 'helpdesk-safety'
};

function normalizeSuiteSection(key) {
  return SUITE_SECTION_ALIASES[String(key || '').trim()] || 'students';
}

// Track quota consumption locally & surface warning
function bumpEmailQuota(count = 1) {
  const today = new Date().toISOString().slice(0, 10);
  const q = readJson(KEYS.emailQuota, { date: today, sent: 0, limit: GAS_DAILY_EMAIL_LIMIT });
  const next = q.date === today ? { ...q, sent: Number(q.sent || 0) + count } : { date: today, sent: count, limit: GAS_DAILY_EMAIL_LIMIT };
  writeJson(KEYS.emailQuota, next);
  return next;
}

function getEmailQuotaState() {
  const today = new Date().toISOString().slice(0, 10);
  const q = readJson(KEYS.emailQuota, { date: today, sent: 0, limit: GAS_DAILY_EMAIL_LIMIT });
  if (q.date !== today) {
    return { date: today, sent: 0, limit: Number(q.limit || GAS_DAILY_EMAIL_LIMIT) };
  }
  return { date: q.date, sent: Number(q.sent || 0), limit: Number(q.limit || GAS_DAILY_EMAIL_LIMIT) };
}

function recordAlertDeliveryLog(entry) {
  const logs = readJson(KEYS.alertLogs, []);
  logs.unshift({
    id: `AL-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    ts: new Date().toISOString(),
    channel: entry.channel || 'Email',
    recipient: entry.recipient || 'Unknown',
    subject: entry.subject || 'System Alert',
    status: entry.status || 'sent',
    error: entry.error || '',
    retries: Number(entry.retries || 0),
    payload: entry.payload || null
  });
  writeJson(KEYS.alertLogs, logs.slice(0, 200));
}

function purgeExpiredTrash() {
  const now = Date.now();
  const maxAgeMs = TRASH_RETENTION_DAYS * 86400000;
  const bin = readJson(KEYS.trashBin, []);
  const fresh = bin.filter((item) => {
    const dt = new Date(item.deletedAt || 0).getTime();
    return Number.isNaN(dt) || (now - dt) <= maxAgeMs;
  });
  if (fresh.length !== bin.length) writeJson(KEYS.trashBin, fresh);
  return fresh;
}

// Public helper for soft-deleting an item into the 30-day Trash Bin
window.pushToAdminTrashBin = function (type, label, dataObj) {
  const bin = purgeExpiredTrash();
  bin.unshift({
    id: `TR-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    type: String(type || 'Record'),
    label: String(label || 'Unnamed item'),
    deletedAt: new Date().toISOString(),
    deletedBy: String(window.portalState?.currentUser?.name || window.portalState?.currentUser?.userId || 'Admin'),
    data: dataObj || null
  });
  writeJson(KEYS.trashBin, bin.slice(0, 150));
};

// ---------------------------------------------------------------------------
// Suite Section HTML Builders
// ---------------------------------------------------------------------------

function cardStyle() {
  return 'background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 14px;';
}

function headStyle() {
  return 'display:flex; justify-content:space-between; align-items:flex-start; flex-wrap:wrap; gap:8px; margin-bottom:12px; padding-bottom:8px; border-bottom:1px solid var(--border);';
}

function buildAlertsOpsSection() {
  const logs = readJson(KEYS.alertLogs, []);
  const failedCount = logs.filter((l) => l.status === 'failed').length;
  const optOuts = readJson(KEYS.userOptOuts, {});
  const optOutKeys = Object.keys(optOuts);
  const maintList = readJson(KEYS.maintenanceWindows, []);
  const quota = getEmailQuotaState();
  const quotaPct = Math.min(100, Math.round((quota.sent / Math.max(1, quota.limit)) * 100));
  const quotaColor = quotaPct >= 85 ? '#dc2626' : (quotaPct >= 60 ? '#d97706' : '#059669');
  const users = getAllUsers();

  return `
    <!-- #24 Email Quota Usage Meter -->
    <div style="${cardStyle()} border-top:3px solid ${quotaColor};">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-gauge-high" style="color:${quotaColor};"></i> Email Quota Usage Meter (GAS Daily Limit)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Tracks daily outgoing email volume against Apps Script quota (${esc(quota.date)}).</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="number" id="as-quota-limit-inp" class="form-control" value="${quota.limit}" min="100" max="10000" style="width:96px; min-height:30px; font-size:11.5px; margin:0;" title="Daily Email Limit">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asUpdateEmailQuotaLimit()">Set Limit</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSyncEmailQuotaFromLogs()">Sync</button>
        </div>
      </div>
      <div style="display:flex; align-items:center; justify-content:space-between; font-size:12.5px; font-weight:800; margin-bottom:6px;">
        <span style="color:var(--secondary);">${quota.sent.toLocaleString('en-IN')} / ${quota.limit.toLocaleString('en-IN')} emails used today</span>
        <span style="color:${quotaColor};">${quotaPct}%${quotaPct >= 85 ? ' · Critical Warning' : (quotaPct >= 60 ? ' · Approaching Limit' : ' · Healthy')}</span>
      </div>
      <div style="height:10px; border-radius:999px; background:var(--background); border:1px solid var(--border); overflow:hidden;">
        <div style="height:100%; width:${quotaPct}%; background:${quotaColor}; transition:width 0.25s;"></div>
      </div>
    </div>

    <!-- #1 Alert Delivery Logs & Retry Queue -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-paper-plane" style="color:var(--primary);"></i> Alert Delivery Logs &amp; Retry Queue</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${logs.length} logged dispatches · <strong style="color:${failedCount ? '#dc2626' : '#059669'};">${failedCount} failed / queued</strong></div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asRetryAllFailedAlerts()" ${failedCount ? '' : 'disabled'}><i class="fa-solid fa-rotate-right"></i> Retry Failed (${failedCount})</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asClearAlertLogs()">Clear Logs</button>
        </div>
      </div>
      ${logs.length === 0 ? `<div style="font-size:12px; color:var(--text-muted); padding:10px; background:var(--background); border-radius:8px;">No alert deliveries logged yet. Use the Test Preview Sandbox below to simulate or verify Email/Telegram alerts.</div>` : `
        <div style="overflow-x:auto; max-height:240px;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
              <th style="padding:6px;">Time</th><th style="padding:6px;">Channel</th><th style="padding:6px;">Recipient</th><th style="padding:6px;">Subject</th><th style="padding:6px;">Status</th><th style="padding:6px;">Action</th>
            </tr></thead>
            <tbody>
              ${logs.slice(0, 40).map((l) => `
                <tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px; white-space:nowrap;">${fmtDate(l.ts)}</td>
                  <td style="padding:6px; font-weight:700;">${esc(l.channel)}</td>
                  <td style="padding:6px;">${esc(l.recipient)}</td>
                  <td style="padding:6px;">${esc(l.subject)}${l.error ? `<div style="color:#dc2626; font-size:10.5px;">${esc(l.error)}</div>` : ''}</td>
                  <td style="padding:6px; font-weight:800; color:${l.status === 'failed' ? '#dc2626' : '#059669'};">${esc(l.status.toUpperCase())}${l.retries ? ` (r${l.retries})` : ''}</td>
                  <td style="padding:6px;">${l.status === 'failed' ? `<button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRetrySingleAlert('${esc(l.id)}')">Retry</button>` : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>

    <!-- #4 Telegram/Email Test Preview Sandbox -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-flask" style="color:#7c3aed;"></i> Telegram &amp; Email Test Preview Sandbox</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Preview formatted alerts before broadcasting or sending a test notification.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px; margin-bottom:10px;">
        <div>
          <label style="font-size:11px; font-weight:700; display:block; margin-bottom:3px;">Channel</label>
          <select id="as-sandbox-channel" class="form-control" style="margin:0; min-height:34px; font-size:12px;" onchange="window.asRenderSandboxPreview()">
            <option value="Email">Email (HTML Digest)</option>
            <option value="Telegram">Telegram (Bot Message)</option>
            <option value="WhatsApp">WhatsApp (Text Broadcast)</option>
          </select>
        </div>
        <div>
          <label style="font-size:11px; font-weight:700; display:block; margin-bottom:3px;">Test Recipient</label>
          <input type="text" id="as-sandbox-recipient" class="form-control" value="${esc(window.portalState?.currentUser?.email || 'admin@example.com')}" style="margin:0; min-height:34px; font-size:12px;">
        </div>
        <div>
          <label style="font-size:11px; font-weight:700; display:block; margin-bottom:3px;">Subject / Heading</label>
          <input type="text" id="as-sandbox-subject" class="form-control" value="Live Test Reminder — SSC Skill Exam" style="margin:0; min-height:34px; font-size:12px;" oninput="window.asRenderSandboxPreview()">
        </div>
      </div>
      <textarea id="as-sandbox-body" class="form-control" rows="2" style="font-size:12px; margin-bottom:10px;" oninput="window.asRenderSandboxPreview()">Hi {{name}}, your scheduled Live Test starts in 30 minutes. Please complete the hardware check before joining.</textarea>
      <div id="as-sandbox-preview" style="padding:12px; border-radius:9px; background:var(--background); border:1px dashed var(--border); font-size:12px; margin-bottom:10px;"></div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asSendSandboxTest()"><i class="fa-solid fa-paper-plane"></i> Send &amp; Log Test</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSimulateFailedAlert()"><i class="fa-solid fa-triangle-exclamation"></i> Simulate Queue Retry</button>
      </div>
    </div>

    <!-- #2 Per-User Alert Opt-Out Override -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-user-slash" style="color:#d97706;"></i> Per-User Alert Opt-Out Override</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Suppress email, Telegram, or portal alerts for individual staff or student accounts.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:10px;">
        <input type="text" id="as-optout-user-inp" class="form-control" list="as-users-datalist" placeholder="Enter user email or ID..." style="flex:1; min-width:190px; min-height:34px; font-size:12px; margin:0;">
        <datalist id="as-users-datalist">${users.slice(0, 100).map((u) => `<option value="${esc(u.Email || u.email || u.UserID || u.userId || '')}">${esc(u.Name || u.name || '')}</option>`).join('')}</datalist>
        <select id="as-optout-channel" class="form-control" style="width:150px; min-height:34px; font-size:12px; margin:0;">
          <option value="all">All Alerts</option>
          <option value="email">Email Only</option>
          <option value="telegram">Telegram Only</option>
          <option value="portal">Portal Only</option>
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddUserOptOut()">Add Override</button>
      </div>
      ${optOutKeys.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No per-user opt-out overrides configured.</div>` : `
        <div style="display:flex; flex-direction:column; gap:6px;">
          ${optOutKeys.map((k) => {
            const o = optOuts[k];
            return `<div style="display:flex; justify-content:space-between; align-items:center; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px;">
              <span><strong>${esc(k)}</strong> — muted: <span style="color:#d97706; font-weight:800;">${esc((o.channel || 'all').toUpperCase())}</span> <small style="color:var(--text-muted);">(${fmtDate(o.updatedAt)})</small></span>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRemoveUserOptOut('${esc(k)}')">Remove</button>
            </div>`;
          }).join('')}
        </div>
      `}
    </div>

    <!-- #10 Scheduled Maintenance Windows -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-screwdriver-wrench" style="color:#0284c7;"></i> Scheduled Maintenance Windows</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Plan upcoming downtime notices displayed safely to staff and students.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-maint-title" class="form-control" placeholder="Maintenance title (e.g. Sheet Upgrade)" style="margin:0; min-height:34px; font-size:12px;">
        <input type="datetime-local" id="as-maint-start" class="form-control" style="margin:0; min-height:34px; font-size:12px;">
        <input type="datetime-local" id="as-maint-end" class="form-control" style="margin:0; min-height:34px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asScheduleMaintenance()"><i class="fa-solid fa-calendar-plus"></i> Schedule Window</button>
      </div>
      ${maintList.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No maintenance windows scheduled.</div>` : maintList.map((m) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:6px;">
          <div><strong>${esc(m.title)}</strong><div style="font-size:11px; color:var(--text-muted);">${fmtDate(m.start)} → ${fmtDate(m.end)}</div></div>
          <div style="display:flex; gap:6px; align-items:center;">
            <span style="font-size:10.5px; font-weight:800; color:${m.enabled ? '#d97706' : 'var(--text-muted)'};">${m.enabled ? 'ACTIVE' : 'PAUSED'}</span>
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asToggleMaintenance('${esc(m.id)}')">${m.enabled ? 'Pause' : 'Enable'}</button>
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px; color:#dc2626;" onclick="window.asDeleteMaintenance('${esc(m.id)}')">Remove</button>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

function buildStudentsAccessSection() {
  const users = getAllUsers();
  const history = getAllHistory();
  const liveTests = getAllLiveTests();
  const overrides = readJson(KEYS.attendanceOverrides, []);
  const roleTemplates = readJson(KEYS.roleTemplates, getDefaultRoleTemplates());

  // #7 Churn / Inactive Student Risk Board
  const lastActivityByUser = new Map();
  history.forEach((h) => {
    const k = String(h.userId || h.UserID || h.email || '').trim().toLowerCase();
    const dt = new Date(h.Date || h.date || h.typingDate || 0).getTime();
    if (k && !Number.isNaN(dt) && dt > (lastActivityByUser.get(k) || 0)) lastActivityByUser.set(k, dt);
  });

  const atRisk = users
    .filter((u) => String(u.Role || u.role || 'user').toLowerCase() === 'user')
    .map((u) => {
      const uid = String(u.UserID || u.userId || u.Email || u.email || '').trim();
      const lastMs = lastActivityByUser.get(uid.toLowerCase()) || new Date(u.LastLogin || u.lastLogin || u.CreatedAt || u.createdAt || 0).getTime();
      const idleDays = lastMs > 0 ? Math.floor((Date.now() - lastMs) / 86400000) : 999;
      return { name: u.Name || u.name || uid, uid, batch: u.Batch || u.batch || 'RP-Trail', idleDays };
    })
    .filter((u) => u.idleDays >= 7)
    .sort((a, b) => b.idleDays - a.idleDays);

  // #15 Live Test Integrity & Anomaly Summary
  const anomalies = [];
  history.forEach((h) => {
    const isLive = Boolean(h.isLiveTest || h.IsLiveTest || String(h.examCategory || '').toLowerCase().includes('live'));
    const netWpm = Number(h.netSpeed ?? h.NetSpeed ?? h.wpm ?? 0);
    const acc = Number(h.accuracyPercentage ?? h.AccuracyPercentage ?? 0);
    const tabSwitches = Number(h.tabSwitches ?? h.TabSwitches ?? h.proctorWarnings ?? 0);
    if (isLive && (tabSwitches >= 2 || netWpm >= 210 || (netWpm >= 150 && acc >= 99.5))) {
      anomalies.push({
        student: h.userName || h.UserName || h.userId || 'Student',
        exam: h.examName || h.ExamName || 'Live Test',
        reason: tabSwitches >= 2 ? `${tabSwitches} tab/focus switches` : `Unusual speed spike (${netWpm} WPM / ${acc}%)`,
        date: h.Date || h.date
      });
    }
  });

  // #8 Role & Permission Comparison Matrix
  const allSubtabs = ['content', 'livetests', 'books', 'evaluation', 'users', 'fees', 'attendance-matrix', 'leaderboard', 'batch-discussion', 'outline-replies', 'feedback-admin', 'scheduled-alerts', 'banner', 'subtabs', 'logs', 'enterprise-ops', 'power-suite'];
  const adminUsers = users.filter((u) => ['admin', 'superadmin'].includes(String(u.Role || u.role || '').toLowerCase()));

  return `
    <!-- #6 Student 360° Unified Drawer Launcher -->
    <div style="${cardStyle()} border-top:3px solid var(--primary);">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-id-card-clip" style="color:var(--primary);"></i> Student 360° Unified Drawer</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Open a complete profile drawer with test history, accuracy trends, fees, book orders &amp; tickets.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <input type="text" id="as-s360-search" class="form-control" list="as-users-datalist" placeholder="Search student by Name, ID or Email..." style="flex:1; min-width:200px; min-height:36px; font-size:12.5px; margin:0;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.openStudent360Drawer(document.getElementById('as-s360-search')?.value || '')"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open 360° Drawer</button>
      </div>
    </div>

    <!-- #7 Automated Churn / Inactive Student Risk Board -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-user-clock" style="color:#dc2626;"></i> Churn &amp; Inactive Student Risk Board</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Students inactive for 7+ days (${atRisk.length} flagged).</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportRiskBoardCsv()"><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      ${atRisk.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">No inactive student churn risks detected.</div>` : `
        <div style="overflow-x:auto; max-height:220px;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;"><th style="padding:6px;">Student</th><th style="padding:6px;">Batch</th><th style="padding:6px;">Risk</th><th style="padding:6px;">Action</th></tr></thead>
            <tbody>
              ${atRisk.slice(0, 30).map((r) => {
                const lvl = r.idleDays >= 21 ? { t: 'HIGH', c: '#dc2626' } : (r.idleDays >= 14 ? { t: 'MEDIUM', c: '#d97706' } : { t: 'WATCH', c: '#0284c7' });
                return `<tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px;"><strong>${esc(r.name)}</strong> <small style="color:var(--text-muted);">(${esc(r.uid)})</small></td>
                  <td style="padding:6px;">${esc(r.batch)}</td>
                  <td style="padding:6px; font-weight:800; color:${lvl.c};">${lvl.t} · ${r.idleDays >= 999 ? 'No activity' : `${r.idleDays}d idle`}</td>
                  <td style="padding:6px;"><button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.openStudent360Drawer('${esc(r.uid)}')">Inspect</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>

    <!-- #8 Side-by-Side Role & Admin Permission Comparison (+ Templates) -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-table-columns" style="color:#4f46e5;"></i> Role &amp; Permission Comparison Matrix + Templates</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Compare module permissions side-by-side and copy quick role templates.</div>
        </div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
        ${Object.entries(roleTemplates).map(([key, tpl]) => `
          <button type="button" class="btn btn-secondary btn-sm" style="font-size:11px;" onclick="window.asCopyRoleTemplate('${esc(key)}')"><i class="fa-solid fa-copy"></i> ${esc(tpl.label)} (${tpl.perms.length})</button>
        `).join('')}
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%; border-collapse:collapse; font-size:11px;">
          <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
            <th style="padding:5px;">Module</th>
            ${Object.values(roleTemplates).map((t) => `<th style="padding:5px; text-align:center;">${esc(t.label)}</th>`).join('')}
            ${adminUsers.slice(0, 3).map((a) => `<th style="padding:5px; text-align:center;">${esc((a.Name || a.name || 'Admin').split(' ')[0])}</th>`).join('')}
          </tr></thead>
          <tbody>
            ${allSubtabs.map((st) => `
              <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:4px 5px; font-weight:700;">${esc(st)}</td>
                ${Object.values(roleTemplates).map((t) => `<td style="padding:4px; text-align:center; color:${t.perms.includes(st) ? '#059669' : '#94a3b8'};">${t.perms.includes(st) ? '✓' : '—'}</td>`).join('')}
                ${adminUsers.slice(0, 3).map((a) => {
                  const isSa = String(a.Role || a.role || '').toLowerCase() === 'superadmin';
                  const rawP = String(a.Permissions || a.permissions || '').toLowerCase();
                  const has = isSa || rawP === 'all' || rawP.includes(st);
                  return `<td style="padding:4px; text-align:center; color:${has ? '#059669' : '#94a3b8'};">${has ? '✓' : '—'}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- #14 Manual Bulk Attendance Override -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-calendar-day" style="color:#0d9488;"></i> Manual Bulk Attendance Override</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Mark Holiday, Exam Day, or Excused Absence across an entire batch without penalizing streaks.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="date" id="as-att-date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-att-batch" class="form-control" value="ALL" placeholder="Batch or ALL" style="margin:0; min-height:34px; font-size:12px;">
        <select id="as-att-type" class="form-control" style="margin:0; min-height:34px; font-size:12px;">
          <option value="HOLIDAY">Official Holiday</option>
          <option value="EXAM_DAY">Live Exam Day</option>
          <option value="EXCUSED">Excused Absence</option>
        </select>
        <input type="text" id="as-att-note" class="form-control" placeholder="Reason / Note" style="margin:0; min-height:34px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddAttendanceOverride()">Apply Override</button>
      </div>
      ${overrides.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No attendance overrides saved yet.</div>` : overrides.slice(0, 12).map((o) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <span><strong>${esc(o.date)}</strong> · Batch: ${esc(o.batch)} · <span style="color:#0d9488; font-weight:800;">${esc(o.type)}</span> ${o.note ? `— ${esc(o.note)}` : ''}</span>
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asDeleteAttendanceOverride('${esc(o.id)}')">Undo</button>
        </div>
      `).join('')}
    </div>

    <!-- #15 Live Test Integrity & Anomaly Summary -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-shield-virus" style="color:#dc2626;"></i> Live Test Integrity &amp; Anomaly Summary</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${liveTests.length} live tests scanned · ${anomalies.length} anomalous attempts flagged</div>
        </div>
      </div>
      ${anomalies.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">All scanned Live Test attempts look clean.</div>` : anomalies.slice(0, 20).map((a) => `
        <div style="display:flex; justify-content:space-between; gap:8px; flex-wrap:wrap; padding:7px 10px; border-radius:8px; background:rgba(220,38,38,0.06); border:1px solid rgba(220,38,38,0.22); font-size:12px; margin-bottom:5px;">
          <span><strong>${esc(a.student)}</strong> — ${esc(a.exam)}</span>
          <span style="color:#dc2626; font-weight:800;">${esc(a.reason)}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function buildContentCommerceSection() {
  const materials = getAllMaterials();
  const fees = getAllFees();
  const books = getAllBooks();
  const orders = getAllBookOrders();
  const approvals = readJson(KEYS.approvalQueue, []);
  const versions = readJson(KEYS.materialVersions, []);
  const lowStockRule = readJson(KEYS.lowStockRule, { threshold: 10, autoAlert: true });
  const courierMap = readJson(KEYS.courierTracking, {});
  const refundSla = readJson(KEYS.refundSla, { slaHours: 48, tickets: [] });

  // #12 Duplicate Material & Passage Detector
  const titleMap = new Map();
  materials.forEach((m) => {
    const raw = String(m.Title || m.title || '').trim();
    if (!raw) return;
    const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm) return;
    if (!titleMap.has(norm)) titleMap.set(norm, []);
    titleMap.get(norm).push(m);
  });
  const dupGroups = Array.from(titleMap.entries()).filter(([, arr]) => arr.length > 1);

  // #13 Fee Reconciliation & Aging Report (0-30, 31-60, 60+ days)
  const aging = { b0_30: 0, b31_60: 0, b60p: 0, totalPending: 0, count: 0 };
  fees.forEach((f) => {
    const st = String(f.Status || f.status || '').toLowerCase();
    const amt = Number(f.Balance || f.remainingBalance || f.Amount || f.amount || 0);
    if (['pending', 'due', 'partial', 'unpaid'].some((k) => st.includes(k)) && amt > 0) {
      const age = daysBetween(f.Date || f.date || f.CreatedAt || f.createdAt) ?? 0;
      aging.totalPending += amt;
      aging.count++;
      if (age <= 30) aging.b0_30 += amt;
      else if (age <= 60) aging.b31_60 += amt;
      else aging.b60p += amt;
    }
  });

  // #16 Low-Stock Books
  const threshold = Math.max(1, Number(lowStockRule.threshold || 10));
  const lowStockBooks = books.filter((b) => {
    const stock = b.stock ?? b.Stock ?? b.qty ?? b.quantity;
    return stock !== undefined && stock !== '' && Number(stock) <= threshold;
  });

  return `
    <!-- #9 Sub-Admin Upload Approval Workflow -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-clipboard-check" style="color:var(--primary);"></i> Sub-Admin Upload Approval Workflow</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Review sub-admin drafts with Pending Review / Approve / Reject workflow.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asAddPendingUploadSample()"><i class="fa-solid fa-plus"></i> Queue Review Item</button>
      </div>
      ${approvals.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No sub-admin uploads awaiting approval.</div>` : approvals.map((a) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:6px;">
          <div>
            <strong>${esc(a.title)}</strong> <small style="color:var(--text-muted);">by ${esc(a.author)} · ${esc(a.category)}</small>
            <div style="font-size:10.5px; color:${a.status === 'APPROVED' ? '#059669' : (a.status === 'REJECTED' ? '#dc2626' : '#d97706')}; font-weight:800;">${esc(a.status)}</div>
          </div>
          ${a.status === 'PENDING' ? `<div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-success btn-sm" style="padding:3px 9px; font-size:11px;" onclick="window.asReviewApproval('${esc(a.id)}', 'APPROVED')">Approve</button>
            <button type="button" class="btn btn-danger btn-sm" style="padding:3px 9px; font-size:11px;" onclick="window.asReviewApproval('${esc(a.id)}', 'REJECTED')">Reject</button>
          </div>` : ''}
        </div>
      `).join('')}
    </div>

    <!-- #11 Material Version History & Rollback -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-clock-rotate-left" style="color:#4f46e5;"></i> Material Version History &amp; Rollback</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Capture snapshots of uploaded materials before edits and restore older versions.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSnapshotMaterialsNow()"><i class="fa-solid fa-camera"></i> Snapshot Current (${materials.length})</button>
      </div>
      ${versions.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No material snapshots saved yet. Click "Snapshot Current" to create a rollback point.</div>` : versions.slice(0, 10).map((v) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <span><strong>${esc(v.label)}</strong> · ${v.count} items · <small style="color:var(--text-muted);">${fmtDate(v.ts)}</small></span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asExportMaterialSnapshot('${esc(v.id)}')">JSON</button>
            <button type="button" class="btn btn-primary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRollbackMaterialSnapshot('${esc(v.id)}')">Restore</button>
          </div>
        </div>
      `).join('')}
    </div>

    <!-- #12 Duplicate Material & Passage Detector -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-clone" style="color:#d97706;"></i> Duplicate Material &amp; Passage Detector</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Scanned ${materials.length} items · <strong>${dupGroups.length}</strong> duplicate title group${dupGroups.length === 1 ? '' : 's'} detected.</div>
        </div>
      </div>
      ${dupGroups.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">Zero duplicate material titles found.</div>` : dupGroups.slice(0, 15).map(([norm, items]) => `
        <div style="padding:7px 10px; border-radius:8px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.3); font-size:12px; margin-bottom:5px;">
          <strong>${esc(items[0].Title || items[0].title || norm)}</strong> <span style="color:#b45309; font-weight:800;">(${items.length} copies)</span>
          <div style="font-size:11px; color:var(--text-muted);">IDs: ${items.map((x) => esc(x.ID || x.id || '?')).join(', ')}</div>
        </div>
      `).join('')}
    </div>

    <!-- #13 Fee Reconciliation & Aging Report -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-file-invoice-dollar" style="color:#059669;"></i> Fee Reconciliation &amp; Aging Report</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${aging.count} pending entries totaling ₹${aging.totalPending.toLocaleString('en-IN')}.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportFeeAgingCsv()"><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px;">
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">0–30 Days</div><div style="font-size:18px; font-weight:800; color:#059669;">₹${aging.b0_30.toLocaleString('en-IN')}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">31–60 Days</div><div style="font-size:18px; font-weight:800; color:#d97706;">₹${aging.b31_60.toLocaleString('en-IN')}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">60+ Days Overdue</div><div style="font-size:18px; font-weight:800; color:#dc2626;">₹${aging.b60p.toLocaleString('en-IN')}</div></div>
      </div>
    </div>

    <!-- #16 Automated Book Low-Stock Threshold Rules -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-boxes-stacked" style="color:#ea580c;"></i> Book Low-Stock Threshold Rules</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Highlight books at or below threshold (${lowStockBooks.length} low-stock).</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="number" id="as-lowstock-thresh" class="form-control" value="${threshold}" min="1" max="500" style="width:74px; min-height:30px; font-size:12px; margin:0;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asSaveLowStockRule()">Save Rule</button>
        </div>
      </div>
      ${lowStockBooks.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">All tracked books are above threshold (${threshold} copies).</div>` : lowStockBooks.map((b) => `
        <div style="display:flex; justify-content:space-between; padding:6px 10px; border-radius:8px; background:rgba(234,88,12,0.08); border:1px solid rgba(234,88,12,0.28); font-size:12px; margin-bottom:4px;">
          <strong>${esc(b.title || b.Title || 'Book')}</strong>
          <span style="color:#c2410c; font-weight:800;">${esc(b.stock ?? b.Stock ?? 0)} left</span>
        </div>
      `).join('')}
    </div>

    <!-- #17 Courier Tracking Sync & Status Webhooks -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-truck-fast" style="color:#0284c7;"></i> Courier Tracking Sync &amp; Status Webhooks</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Attach AWB / tracking numbers and sync delivery status updates (${orders.length} orders loaded).</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-courier-order-id" class="form-control" placeholder="Order ID" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-courier-awb" class="form-control" placeholder="AWB / Tracking No." style="margin:0; min-height:34px; font-size:12px;">
        <select id="as-courier-status" class="form-control" style="margin:0; min-height:34px; font-size:12px;">
          <option value="Packed">Packed</option>
          <option value="Dispatched">Dispatched</option>
          <option value="In Transit">In Transit</option>
          <option value="Out for Delivery">Out for Delivery</option>
          <option value="Delivered">Delivered</option>
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asSaveCourierStatus()">Sync Status</button>
      </div>
      ${Object.keys(courierMap).length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No tracking entries synced yet.</div>` : Object.entries(courierMap).map(([oid, info]) => `
        <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; padding:6px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
          <span><strong>#${esc(oid)}</strong> · AWB: <code>${esc(info.awb)}</code></span>
          <span style="color:#0284c7; font-weight:800;">${esc(info.status)} <small style="color:var(--text-muted);">(${fmtDate(info.updatedAt)})</small></span>
        </div>
      `).join('')}
    </div>

    <!-- #18 Refund SLA & Escalation Timer -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-hourglass-half" style="color:#dc2626;"></i> Refund SLA &amp; 48h Escalation Timer</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Track refund turnaround against ${Number(refundSla.slaHours || 48)}h SLA with automatic escalation flags.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asAddRefundTicket()"><i class="fa-solid fa-plus"></i> Log Refund</button>
      </div>
      ${(refundSla.tickets || []).length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No active refund requests logged.</div>` : (refundSla.tickets || []).map((t) => {
        const hrs = Math.floor((Date.now() - new Date(t.createdAt).getTime()) / 3600000);
        const breached = t.status !== 'RESOLVED' && hrs >= Number(refundSla.slaHours || 48);
        return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:${breached ? 'rgba(220,38,38,0.08)' : 'var(--background)'}; border:1px solid ${breached ? 'rgba(220,38,38,0.35)' : 'var(--border)'}; font-size:12px; margin-bottom:5px;">
          <span><strong>${esc(t.student)}</strong> · ₹${Number(t.amount || 0).toLocaleString('en-IN')} · ${hrs}h elapsed ${breached ? '<strong style="color:#dc2626;">[ESCALATED]</strong>' : ''}</span>
          ${t.status === 'RESOLVED' ? `<span style="color:#059669; font-weight:800;">RESOLVED</span>` : `<button type="button" class="btn btn-success btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asResolveRefund('${esc(t.id)}')">Mark Resolved</button>`}
        </div>`;
      }).join('')}
    </div>
  `;
}

function buildSupportGovernanceSection() {
  const feedbacks = getAllFeedback();
  const history = getAllHistory();
  const canned = readJson(KEYS.cannedReplies, getDefaultCannedReplies());
  const ticketSla = readJson(KEYS.ticketSla, {});
  const execCfg = readJson(KEYS.execSnapshotCfg, { enabled: false, recipient: '', dayOfMonth: 1, lastSentMonth: '' });
  const trash = purgeExpiredTrash();

  // #21 Cohort & Batch-vs-Batch Analytics Comparison
  const batchStats = new Map();
  history.forEach((h) => {
    const b = String(h.batch || h.Batch || 'RP-Trail').trim() || 'RP-Trail';
    const wpm = Number(h.netSpeed ?? h.NetSpeed ?? h.wpm ?? 0);
    const acc = Number(h.accuracyPercentage ?? h.AccuracyPercentage ?? 0);
    if (!batchStats.has(b)) batchStats.set(b, { batch: b, tests: 0, wpmSum: 0, accSum: 0, users: new Set() });
    const s = batchStats.get(b);
    s.tests++;
    if (wpm > 0) s.wpmSum += wpm;
    if (acc > 0) s.accSum += acc;
    s.users.add(String(h.userId || h.UserID || '').toLowerCase());
  });
  const cohorts = Array.from(batchStats.values())
    .map((s) => ({
      batch: s.batch,
      students: s.users.size,
      tests: s.tests,
      avgWpm: s.tests ? (s.wpmSum / s.tests).toFixed(1) : '0.0',
      avgAcc: s.tests ? (s.accSum / s.tests).toFixed(1) : '0.0'
    }))
    .sort((a, b) => Number(b.avgWpm) - Number(a.avgWpm));

  // #19 Feedback SLA KPIs
  const resolvedCount = Object.values(ticketSla).filter((t) => t.status === 'RESOLVED').length;

  return `
    <!-- #19 Feedback & Outline Ticket SLA Tracking -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-headset" style="color:var(--primary);"></i> Feedback &amp; Outline Ticket SLA Tracking</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${feedbacks.length} tickets loaded · ${resolvedCount} marked resolved with SLA metadata.</div>
        </div>
      </div>
      ${feedbacks.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No feedback tickets loaded right now.</div>` : `
        <div style="overflow-x:auto; max-height:220px;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;"><th style="padding:6px;">Ticket</th><th style="padding:6px;">Priority</th><th style="padding:6px;">Owner</th><th style="padding:6px;">Status</th></tr></thead>
            <tbody>
              ${feedbacks.slice(0, 20).map((f, i) => {
                const tid = String(f.ID || f.id || `FB-${i}`);
                const meta = ticketSla[tid] || { priority: 'Normal', owner: 'Unassigned', status: 'OPEN' };
                return `<tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px;"><strong>${esc(f.Name || f.name || f.UserName || 'User')}</strong><div style="font-size:11px; color:var(--text-muted);">${esc(String(f.Message || f.message || '').slice(0, 65))}</div></td>
                  <td style="padding:6px;"><select onchange="window.asUpdateTicketMeta('${esc(tid)}', 'priority', this.value)" style="font-size:11px; padding:2px 4px;">
                    <option ${meta.priority === 'High' ? 'selected' : ''}>High</option>
                    <option ${meta.priority === 'Normal' ? 'selected' : ''}>Normal</option>
                    <option ${meta.priority === 'Low' ? 'selected' : ''}>Low</option>
                  </select></td>
                  <td style="padding:6px;"><input type="text" value="${esc(meta.owner)}" onblur="window.asUpdateTicketMeta('${esc(tid)}', 'owner', this.value)" style="width:105px; font-size:11px; padding:2px 5px; border:1px solid var(--border); border-radius:4px;"></td>
                  <td style="padding:6px;"><select onchange="window.asUpdateTicketMeta('${esc(tid)}', 'status', this.value)" style="font-size:11px; padding:2px 4px;">
                    <option ${meta.status === 'OPEN' ? 'selected' : ''}>OPEN</option>
                    <option ${meta.status === 'IN_PROGRESS' ? 'selected' : ''}>IN_PROGRESS</option>
                    <option ${meta.status === 'RESOLVED' ? 'selected' : ''}>RESOLVED</option>
                  </select></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>

    <!-- #20 Canned Reply Templates -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-comment-dots" style="color:#0284c7;"></i> Canned Reply Templates</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">One-click reusable replies for Feedback &amp; Outline Desks.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-canned-title" class="form-control" placeholder="Template title" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-canned-cat" class="form-control" placeholder="Category (Fees / Outlines)" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-canned-body" class="form-control" placeholder="Reply message..." style="margin:0; min-height:34px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddCannedReply()">Save Template</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:8px;">
        ${canned.map((c) => `
          <div style="padding:9px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:11.5px; display:flex; flex-direction:column; gap:5px;">
            <div style="display:flex; justify-content:space-between; gap:6px;"><strong>${esc(c.title)}</strong><span style="color:var(--primary); font-weight:800;">${esc(c.category)}</span></div>
            <div style="color:var(--text-muted);">${esc(c.body)}</div>
            <div style="display:flex; gap:6px; margin-top:auto;">
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asCopyCannedReply('${esc(c.id)}')">Copy</button>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; color:#dc2626;" onclick="window.asDeleteCannedReply('${esc(c.id)}')">Delete</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- #21 Cohort & Batch-vs-Batch Analytics Comparison -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-chart-column" style="color:#7c3aed;"></i> Cohort &amp; Batch-vs-Batch Analytics Comparison</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Compare average WPM, accuracy, and participation across batches.</div>
        </div>
      </div>
      ${cohorts.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No test history available for cohort comparison.</div>` : `
        <div style="display:flex; flex-direction:column; gap:7px;">
          ${cohorts.map((c) => {
            const pct = Math.min(100, Math.round((Number(c.avgWpm) / Math.max(1, Number(cohorts[0].avgWpm))) * 100));
            return `<div>
              <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700;">
                <span>${esc(c.batch)} <small style="color:var(--text-muted);">(${c.students} students · ${c.tests} tests)</small></span>
                <span style="color:var(--primary);">${c.avgWpm} WPM · ${c.avgAcc}% Acc</span>
              </div>
              <div style="height:8px; background:var(--background); border-radius:999px; overflow:hidden; border:1px solid var(--border); margin-top:3px;">
                <div style="height:100%; width:${pct}%; background:linear-gradient(90deg, var(--primary), #4f46e5);"></div>
              </div>
            </div>`;
          }).join('')}
        </div>
      `}
    </div>

    <!-- #22 Automated Monthly Executive Snapshot Email -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-chart-pie" style="color:#059669;"></i> Monthly Executive Snapshot Email</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Configure and preview monthly KPI digest for institute leadership.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:8px;">
        <label style="display:inline-flex; gap:5px; align-items:center; font-size:12px; font-weight:700; margin:0;">
          <input type="checkbox" id="as-exec-enabled" ${execCfg.enabled ? 'checked' : ''}> Enable Monthly Snapshot
        </label>
        <input type="email" id="as-exec-email" class="form-control" value="${esc(execCfg.recipient || window.portalState?.currentUser?.email || '')}" placeholder="Recipient email" style="flex:1; min-width:190px; min-height:34px; font-size:12px; margin:0;">
        <select id="as-exec-day" class="form-control" style="width:110px; min-height:34px; font-size:12px; margin:0;">
          ${[1, 5, 10, 15, 28].map((d) => `<option value="${d}" ${Number(execCfg.dayOfMonth) === d ? 'selected' : ''}>Day ${d}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asSaveExecSnapshot()">Save</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asDownloadExecSnapshot()">Download Digest</button>
      </div>
    </div>

    <!-- #23 Global Undo / Soft-Delete Trash Bin (30-Day Restore) -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-trash-can-arrow-up" style="color:#d97706;"></i> Soft-Delete Trash Bin (30-Day Retention)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${trash.length} recoverable item${trash.length === 1 ? '' : 's'}.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asEmptyTrashBin()" ${trash.length ? '' : 'disabled'}>Empty Trash</button>
      </div>
      ${trash.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Trash bin is empty.</div>` : trash.map((t) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <span><strong>[${esc(t.type)}]</strong> ${esc(t.label)} <small style="color:var(--text-muted);">· deleted ${fmtDate(t.deletedAt)}</small></span>
          <button type="button" class="btn btn-success btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRestoreTrashItem('${esc(t.id)}')">Restore</button>
        </div>
      `).join('')}
    </div>

    <!-- #25 Exportable Admin Compliance / Audit Pack -->
    <div style="${cardStyle()} border-top:3px solid #059669;">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-box-archive" style="color:#059669;"></i> Exportable Admin Compliance &amp; Audit Pack</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Download full governance bundle (alerts, overrides, approvals, tickets, cohorts, trash) as JSON or CSV.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asExportCompliancePack('json')"><i class="fa-solid fa-file-code"></i> Export Audit Bundle (JSON)</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportCompliancePack('csv')"><i class="fa-solid fa-file-csv"></i> Export Summary (CSV)</button>
      </div>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Clean, User-Friendly Power Suite (3 Focused Tabs — Zero Duplicates)
// ---------------------------------------------------------------------------
const SUITE_SECTIONS_META = [
  {
    id: 'students',
    label: 'Students & Batches',
    icon: 'fa-users-viewfinder',
    hint: 'Look up any student, find inactive learners, compare batch performance, calculate transfers, and view staff activity.'
  },
  {
    id: 'content-money',
    label: 'Content & Money',
    icon: 'fa-layer-group',
    hint: 'Find duplicate titles or broken links, check exam clashes, score passage difficulty, and track overdue fees, book stock & coupons.'
  },
  {
    id: 'helpdesk-safety',
    label: 'Helpdesk & Safety',
    icon: 'fa-shield-halved',
    hint: 'Save quick replies, capture local backups, manage holidays & attendance overrides, check email quota, restore deleted items, and export summaries.'
  }
];

const SUITE_EXISTING_TAB_JUMPS = [
  { label: 'Maintenance', tab: 'banner', icon: 'fa-screwdriver-wrench', title: 'Open Banner & Maintenance Studio' },
  { label: 'CSV Import', tab: 'enterprise-ops', icon: 'fa-file-import', title: 'Open Branch Ops → Bulk CSV Onboarding' },
  { label: 'Coupons & Orders', tab: 'books', icon: 'fa-ticket', title: 'Open Book Store (Coupons & Orders)' },
  { label: 'Live Proctoring', tab: 'livetests', icon: 'fa-radar', title: 'Open Live Scheduled Tests & Proctoring Monitor' },
  { label: 'Alerts & Backups', tab: 'scheduled-alerts', icon: 'fa-bell', title: 'Open Scheduled Alerts & Auto-Reports' },
  { label: 'Permissions', tab: 'users', icon: 'fa-users-gear', title: 'Open Users & Tab Permissions' },
  { label: 'Audit Logs', tab: 'logs', icon: 'fa-file-shield', title: 'Open Security & Activity Audit Logs' },
  { label: 'Attendance', tab: 'attendance-matrix', icon: 'fa-table-cells', title: 'Open Monthly Attendance Matrix' }
];

const SUITE_TOOL_INDEX = [
  // Students & Batches
  { section: 'students', mode: 'live', title: 'Student 360° Lookup', desc: 'Open tests, accuracy, fees, book orders, and tickets for any student.' },
  { section: 'students', mode: 'live', title: 'Inactive Students (7+ Days)', desc: 'Spot students who stopped practicing and export CSV.' },
  { section: 'students', mode: 'live', title: 'Batch vs Batch Comparison', desc: 'Compare average WPM, accuracy, and tests across batches.' },
  { section: 'students', mode: 'local', title: 'Batch Transfer Helper', desc: 'Calculate pro-rata fee credit and keep a local transfer log.' },
  { section: 'students', mode: 'live', title: 'Staff Activity Heatmap', desc: 'See which days and hours your team is most active.' },
  { section: 'students', mode: 'live', title: 'Role Templates Quick Copy', desc: 'Compare admin permissions side-by-side and copy role presets.' },
  // Content & Money
  { section: 'content-money', mode: 'live', title: 'Duplicate Material Finder', desc: 'Scan uploaded materials for repeated titles.' },
  { section: 'content-money', mode: 'live', title: 'Broken Media Link Checker', desc: 'Check audio, PDF, and video links for mistakes or timeouts.' },
  { section: 'content-money', mode: 'local', title: 'Passage Readability Checker', desc: 'Measure word length, difficulty score, and recommended WPM.' },
  { section: 'content-money', mode: 'live', title: 'Exam Schedule Conflict Checker', desc: 'Catch overlapping live tests and test a new time slot.' },
  { section: 'content-money', mode: 'live', title: 'Fee Overdue Aging', desc: 'Group pending fees into 0–30, 31–60, and 60+ day buckets.' },
  { section: 'content-money', mode: 'live', title: 'Low-Stock Books Alert', desc: 'Set a copy threshold and see books running low.' },
  { section: 'content-money', mode: 'live', title: 'Coupon Usage Summary', desc: 'View coupon uses, discounts given, and order revenue.' },
  // Helpdesk & Safety
  { section: 'helpdesk-safety', mode: 'local', title: 'Saved Quick Replies', desc: 'Reusable reply templates for Feedback and Outlines.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Material Backup Snapshots', desc: 'Save local rollback points before editing materials.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Holiday & Attendance Overrides', desc: 'Add institute holidays and sync them to batch overrides.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Email Quota Tracker', desc: 'Track today’s outgoing emails against the 1,500 daily limit.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Soft-Delete Trash Bin', desc: 'Restore items deleted from Power Suite within 30 days.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Audit Summary Export', desc: 'Download Power Suite notes and settings as JSON or CSV.' },
  { section: 'helpdesk-safety', mode: 'local', title: 'Message Preview & Device Info', desc: 'Preview alert text safely and view your current browser info.' },
  // Redirects for tools that already live in dedicated Admin tabs
  { externalTab: 'banner', externalLabel: 'Banner & Maintenance Studio', title: 'Maintenance Mode & Schedules', desc: 'Turn on full-site or per-tab maintenance and schedule start/end times.' },
  { externalTab: 'enterprise-ops', externalLabel: 'Branch Ops', title: 'Bulk CSV Student Import', desc: 'Import students in bulk from CSV in Branch Ops → Bulk CSV Onboarding.' },
  { externalTab: 'books', externalLabel: 'Book Store', title: 'Coupon Codes & Courier Orders', desc: 'Create book coupons and manage shipping/tracking in RP Book Store.' },
  { externalTab: 'livetests', externalLabel: 'Live Scheduled Tests', title: 'Live Exam Proctoring Monitor', desc: 'Monitor live test participants and exam integrity in real time.' },
  { externalTab: 'scheduled-alerts', externalLabel: 'Scheduled Alerts', title: 'Test Reminders, Daily Reports & Backups', desc: 'Send real email/Telegram reminders, reports, and cloud backups.' },
  { externalTab: 'users', externalLabel: 'Users & Permissions', title: 'Edit User Roles & Tab Permissions', desc: 'Assign real staff/student roles and tab access.' },
  { externalTab: 'logs', externalLabel: 'Security & Logs', title: 'Full Activity Audit Logs', desc: 'Search and export all real portal activity logs.' },
  { externalTab: 'attendance-matrix', externalLabel: 'Attendance Matrix', title: 'Student Monthly Attendance', desc: 'View monthly attendance and streaks per batch.' }
];

function computePowerSuiteLiveStats() {
  const users = getAllUsers();
  const history = getAllHistory();
  const materials = getAllMaterials();
  const books = getAllBooks();
  const lowStockRule = readJson(KEYS.lowStockRule, { threshold: 10 });
  const threshold = Math.max(1, Number(lowStockRule.threshold || 10));

  const lastActivityByUser = new Map();
  history.forEach((h) => {
    const k = String(h.userId || h.UserID || h.email || '').trim().toLowerCase();
    const dt = new Date(h.Date || h.date || h.typingDate || 0).getTime();
    if (k && !Number.isNaN(dt) && dt > (lastActivityByUser.get(k) || 0)) lastActivityByUser.set(k, dt);
  });
  const inactiveCount = users
    .filter((u) => String(u.Role || u.role || 'user').toLowerCase() === 'user')
    .filter((u) => {
      const uid = String(u.UserID || u.userId || u.Email || u.email || '').trim();
      const lastMs = lastActivityByUser.get(uid.toLowerCase()) || new Date(u.LastLogin || u.lastLogin || u.CreatedAt || u.createdAt || 0).getTime();
      const idleDays = lastMs > 0 ? Math.floor((Date.now() - lastMs) / 86400000) : 999;
      return idleDays >= 7;
    }).length;

  const titleMap = new Map();
  materials.forEach((m) => {
    const raw = String(m.Title || m.title || '').trim();
    if (!raw) return;
    const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm) return;
    titleMap.set(norm, (titleMap.get(norm) || 0) + 1);
  });
  let duplicateGroupCount = 0;
  titleMap.forEach((cnt) => { if (cnt > 1) duplicateGroupCount++; });

  const lowStockCount = books.filter((b) => {
    const stock = b.stock ?? b.Stock ?? b.qty ?? b.quantity;
    return stock !== undefined && stock !== '' && Number(stock) <= threshold;
  }).length;

  return { inactiveCount, duplicateGroupCount, lowStockCount, threshold };
}

function buildCleanStudentsSection() {
  const users = getAllUsers();
  const history = getAllHistory();
  const transfers = readJson(KEYS.batchTransfers, []);
  const roleTemplates = readJson(KEYS.roleTemplates, getDefaultRoleTemplates());

  const lastActivityByUser = new Map();
  history.forEach((h) => {
    const k = String(h.userId || h.UserID || h.email || '').trim().toLowerCase();
    const dt = new Date(h.Date || h.date || h.typingDate || 0).getTime();
    if (k && !Number.isNaN(dt) && dt > (lastActivityByUser.get(k) || 0)) lastActivityByUser.set(k, dt);
  });
  const atRisk = users
    .filter((u) => String(u.Role || u.role || 'user').toLowerCase() === 'user')
    .map((u) => {
      const uid = String(u.UserID || u.userId || u.Email || u.email || '').trim();
      const lastMs = lastActivityByUser.get(uid.toLowerCase()) || new Date(u.LastLogin || u.lastLogin || u.CreatedAt || u.createdAt || 0).getTime();
      const idleDays = lastMs > 0 ? Math.floor((Date.now() - lastMs) / 86400000) : 999;
      return { name: u.Name || u.name || uid, uid, batch: u.Batch || u.batch || 'RP-Trail', idleDays };
    })
    .filter((u) => u.idleDays >= 7)
    .sort((a, b) => b.idleDays - a.idleDays);

  // Batch vs Batch comparison
  const batchStats = new Map();
  history.forEach((h) => {
    const b = String(h.batch || h.Batch || 'RP-Trail').trim() || 'RP-Trail';
    const wpm = Number(h.netSpeed ?? h.NetSpeed ?? h.wpm ?? 0);
    const acc = Number(h.accuracyPercentage ?? h.AccuracyPercentage ?? 0);
    if (!batchStats.has(b)) batchStats.set(b, { batch: b, tests: 0, wpmSum: 0, accSum: 0, users: new Set() });
    const s = batchStats.get(b);
    s.tests++;
    if (wpm > 0) s.wpmSum += wpm;
    if (acc > 0) s.accSum += acc;
    s.users.add(String(h.userId || h.UserID || '').toLowerCase());
  });
  const cohorts = Array.from(batchStats.values())
    .map((s) => ({
      batch: s.batch,
      students: s.users.size,
      tests: s.tests,
      avgWpm: s.tests ? (s.wpmSum / s.tests).toFixed(1) : '0.0',
      avgAcc: s.tests ? (s.accSum / s.tests).toFixed(1) : '0.0'
    }))
    .sort((a, b) => Number(b.avgWpm) - Number(a.avgWpm));

  // Staff Activity Heatmap
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const slotNames = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'];
  const heat = Array.from({ length: 7 }, () => Array(6).fill(0));
  const actorCounts = new Map();
  let heatTotal = 0;
  getAllAdminLogsForHeatmap().forEach((lg) => {
    const rawTs = lg.Timestamp || lg.timestamp || lg.Date || lg.date || lg.ts || lg.createdAt;
    const dt = new Date(rawTs);
    if (Number.isNaN(dt.getTime())) return;
    const d = dt.getDay();
    const s = Math.floor(dt.getHours() / 4);
    heat[d][s]++;
    heatTotal++;
    const actor = String(lg.User || lg.user || lg.Admin || lg.admin || lg.Email || '').trim();
    if (actor) actorCounts.set(actor, (actorCounts.get(actor) || 0) + 1);
  });
  const maxHeat = Math.max(1, ...heat.flat());
  let peakDay = 0, peakSlot = 0;
  for (let d = 0; d < 7; d++) {
    for (let s = 0; s < 6; s++) {
      if (heat[d][s] > heat[peakDay][peakSlot]) { peakDay = d; peakSlot = s; }
    }
  }
  const topActor = Array.from(actorCounts.entries()).sort((a, b) => b[1] - a[1])[0];

  // Role Templates
  const allSubtabs = ['content', 'livetests', 'books', 'evaluation', 'users', 'fees', 'attendance-matrix', 'leaderboard', 'batch-discussion', 'outline-replies', 'feedback-admin', 'scheduled-alerts', 'banner', 'subtabs', 'logs', 'enterprise-ops', 'power-suite'];
  const adminUsers = users.filter((u) => ['admin', 'superadmin'].includes(String(u.Role || u.role || '').toLowerCase()));

  return `
    <div data-ps-mode="live" data-ps-desc="Open tests, accuracy, fees, book orders, and tickets for any student." style="${cardStyle()} border-top:3px solid var(--primary);">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-id-card-clip" style="color:var(--primary);"></i> Student 360° Lookup</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Search by Name, ID, or Email to view a student’s full summary in one side drawer.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <input type="text" id="as-s360-search" class="form-control" list="as-users-datalist" placeholder="Search student by Name, ID or Email..." style="flex:1; min-width:200px; min-height:36px; font-size:12.5px; margin:0;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.openStudent360Drawer(document.getElementById('as-s360-search')?.value || '')"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open 360° Drawer</button>
      </div>
    </div>

    <div data-ps-mode="live" data-ps-desc="Students who have not practiced for 7 or more days." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-user-clock" style="color:#dc2626;"></i> Inactive Students (7+ Days)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${atRisk.length} student${atRisk.length === 1 ? '' : 's'} inactive for 7+ days.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportRiskBoardCsv()"><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      ${atRisk.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">All students have recent activity.</div>` : `
        <div style="overflow-x:auto; max-height:240px;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;"><th style="padding:6px;">Student</th><th style="padding:6px;">Batch</th><th style="padding:6px;">Last Active</th><th style="padding:6px;">Action</th></tr></thead>
            <tbody>
              ${atRisk.slice(0, 30).map((r) => {
                const lvl = r.idleDays >= 21 ? { t: 'HIGH', c: '#dc2626' } : (r.idleDays >= 14 ? { t: 'MEDIUM', c: '#d97706' } : { t: 'WATCH', c: '#0284c7' });
                return `<tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px;"><strong>${esc(r.name)}</strong> <small style="color:var(--text-muted);">(${esc(r.uid)})</small></td>
                  <td style="padding:6px;">${esc(r.batch)}</td>
                  <td style="padding:6px; font-weight:800; color:${lvl.c};">${lvl.t} · ${r.idleDays >= 999 ? 'No activity' : `${r.idleDays}d ago`}</td>
                  <td style="padding:6px;"><button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.openStudent360Drawer('${esc(r.uid)}')">View</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>

    <div data-ps-mode="live" data-ps-desc="Compare average WPM, accuracy, and total tests across batches." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-chart-column" style="color:#7c3aed;"></i> Batch vs Batch Comparison</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Ranked by average net WPM across submitted tests.</div>
        </div>
      </div>
      ${cohorts.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No test history available yet for batch comparison.</div>` : `
        <div style="display:flex; flex-direction:column; gap:8px;">
          ${cohorts.map((c) => {
            const pct = Math.min(100, Math.round((Number(c.avgWpm) / Math.max(1, Number(cohorts[0].avgWpm))) * 100));
            return `<div>
              <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700; flex-wrap:wrap; gap:4px;">
                <span>${esc(c.batch)} <small style="color:var(--text-muted);">(${c.students} students · ${c.tests} tests)</small></span>
                <span style="color:var(--primary);">${c.avgWpm} WPM · ${c.avgAcc}% Acc</span>
              </div>
              <div style="height:8px; background:var(--background); border-radius:999px; overflow:hidden; border:1px solid var(--border); margin-top:3px;">
                <div style="height:100%; width:${pct}%; background:linear-gradient(90deg, var(--primary), #4f46e5);"></div>
              </div>
            </div>`;
          }).join('')}
        </div>
      `}
    </div>

    <div data-ps-mode="local" data-ps-desc="Calculate pro-rata fee credit and log batch transfers locally." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-right-left" style="color:#0284c7;"></i> Batch Transfer Helper</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Quick pro-rata credit calculator. Remember to also update the student’s batch in <strong>Users &amp; Permissions</strong> to save permanently on the server.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportTransfersCsv()" ${transfers.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> Export Log</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-tr-student" class="form-control" list="as-users-datalist" placeholder="Student ID / Email" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-tr-from" class="form-control" list="as-tr-batches-list" placeholder="From Batch" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-tr-to" class="form-control" list="as-tr-batches-list" placeholder="To Batch" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-old-fee" class="form-control" placeholder="Old Fee (₹)" value="1200" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-new-fee" class="form-control" placeholder="New Fee (₹)" value="2000" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-rem-days" class="form-control" placeholder="Remaining Days" value="45" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-tot-days" class="form-control" placeholder="Old Plan Days" value="90" min="1" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:10px;">
        <span id="as-tr-preview">Pro-rata credit: <strong>₹600</strong> · Net payable for upgrade: <strong style="color:var(--primary);">₹1,400</strong></span>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asExecuteBatchTransfer()"><i class="fa-solid fa-check"></i> Save Transfer Note</button>
      </div>
      ${transfers.length ? `<div style="max-height:150px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">
        ${transfers.slice(0, 8).map((t) => `<div style="font-size:11.5px; padding:6px 9px; border-radius:7px; background:var(--background); border:1px solid var(--border); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <span><strong>${esc(t.student)}</strong>: ${esc(t.fromBatch)} → <strong>${esc(t.toBatch)}</strong></span>
          <span>Credit ₹${Number(t.credit || 0).toLocaleString('en-IN')} · ${t.netDelta >= 0 ? `Due ₹${t.netDelta}` : `Refund ₹${Math.abs(t.netDelta)}`} · <small style="color:var(--text-muted);">${fmtDate(t.ts)}</small></span>
        </div>`).join('')}
      </div>` : ''}
    </div>

    <div data-ps-mode="live" data-ps-desc="Shows when staff actions, alerts, and feedback happen most often." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-fire" style="color:#ea580c;"></i> Staff Activity Heatmap</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${heatTotal} actions indexed · Peak: <strong>${dayNames[peakDay]} ${slotNames[peakSlot]}h</strong>${topActor ? ` · Most active: <strong>${esc(topActor[0])}</strong> (${topActor[1]})` : ''}</div>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%; border-collapse:separate; border-spacing:4px; font-size:11px;">
          <thead><tr><th style="text-align:left; width:44px;">Day</th>${slotNames.map((s) => `<th style="text-align:center; color:var(--text-muted);">${s}h</th>`).join('')}</tr></thead>
          <tbody>
            ${dayNames.map((dn, d) => `<tr>
              <td style="font-weight:700; color:var(--secondary);">${dn}</td>
              ${slotNames.map((_, s) => {
                const cnt = heat[d][s];
                const alpha = cnt === 0 ? 0.06 : Math.min(0.95, 0.2 + (cnt / maxHeat) * 0.75);
                const txtColor = cnt > maxHeat * 0.55 ? '#fff' : 'var(--secondary)';
                return `<td title="${dn} ${slotNames[s]}h: ${cnt} events" style="text-align:center; padding:8px 4px; border-radius:6px; font-weight:800; background:rgba(37,99,235,${alpha.toFixed(2)}); color:${txtColor};">${cnt || '·'}</td>`;
              }).join('')}
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div data-ps-mode="live" data-ps-desc="Compare admin module permissions and copy preset lists." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-table-columns" style="color:#4f46e5;"></i> Role Templates Quick Copy</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Compare presets against your current admins. Edit actual permissions inside <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('users')">Users &amp; Permissions</button>.</div>
        </div>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
        ${Object.entries(roleTemplates).map(([key, tpl]) => `
          <button type="button" class="btn btn-secondary btn-sm" style="font-size:11px;" onclick="window.asCopyRoleTemplate('${esc(key)}')"><i class="fa-solid fa-copy"></i> Copy ${esc(tpl.label)} (${tpl.perms.length})</button>
        `).join('')}
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%; border-collapse:collapse; font-size:11px;">
          <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
            <th style="padding:5px;">Module</th>
            ${Object.values(roleTemplates).map((t) => `<th style="padding:5px; text-align:center;">${esc(t.label)}</th>`).join('')}
            ${adminUsers.slice(0, 3).map((a) => `<th style="padding:5px; text-align:center;">${esc((a.Name || a.name || 'Admin').split(' ')[0])}</th>`).join('')}
          </tr></thead>
          <tbody>
            ${allSubtabs.map((st) => `
              <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:4px 5px; font-weight:700;">${esc(st)}</td>
                ${Object.values(roleTemplates).map((t) => `<td style="padding:4px; text-align:center; color:${t.perms.includes(st) ? '#059669' : '#94a3b8'};">${t.perms.includes(st) ? '✓' : '—'}</td>`).join('')}
                ${adminUsers.slice(0, 3).map((a) => {
                  const isSa = String(a.Role || a.role || '').toLowerCase() === 'superadmin';
                  const rawP = String(a.Permissions || a.permissions || '').toLowerCase();
                  const has = isSa || rawP === 'all' || rawP.includes(st);
                  return `<td style="padding:4px; text-align:center; color:${has ? '#059669' : '#94a3b8'};">${has ? '✓' : '—'}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function buildContentMoneySection() {
  const materials = getAllMaterials();
  const fees = getAllFees();
  const books = getAllBooks();
  const liveTests = getAllLiveTests();
  const lowStockRule = readJson(KEYS.lowStockRule, { threshold: 10, autoAlert: true });
  const mediaAudit = readJson(KEYS.mediaLinkAudit, { scannedAt: '', items: [] });
  const customCoupons = readJson(KEYS.couponTracker, []);

  // Duplicate material titles
  const titleMap = new Map();
  materials.forEach((m) => {
    const raw = String(m.Title || m.title || '').trim();
    if (!raw) return;
    const norm = raw.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!norm) return;
    if (!titleMap.has(norm)) titleMap.set(norm, []);
    titleMap.get(norm).push(m);
  });
  const dupGroups = Array.from(titleMap.entries()).filter(([, arr]) => arr.length > 1);

  // Media link audit filtered rows
  const auditItems = Array.isArray(mediaAudit.items) ? mediaAudit.items : [];
  const filteredAudit = mediaAuditFilter === 'ALL'
    ? auditItems
    : auditItems.filter((x) => x.status === mediaAuditFilter);
  const brokenCnt = auditItems.filter((x) => x.status === 'BROKEN').length;
  const warnCnt = auditItems.filter((x) => x.status === 'WARN').length;
  const okCnt = auditItems.filter((x) => x.status === 'OK').length;

  // Exam schedule conflicts
  const conflicts = [];
  for (let i = 0; i < liveTests.length; i++) {
    const a = liveTests[i];
    const sa = new Date(a.startTime).getTime();
    const ea = new Date(a.endTime).getTime();
    if (Number.isNaN(sa) || Number.isNaN(ea) || ea <= sa) continue;
    const ba = String(a.targetBatch || 'ALL').toLowerCase().split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
    for (let j = i + 1; j < liveTests.length; j++) {
      const b = liveTests[j];
      const sb = new Date(b.startTime).getTime();
      const eb = new Date(b.endTime).getTime();
      if (Number.isNaN(sb) || Number.isNaN(eb) || eb <= sb) continue;
      if (sa < eb && sb < ea) {
        const bb = String(b.targetBatch || 'ALL').toLowerCase().split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
        const batchOverlap = ba.includes('all') || bb.includes('all') || ba.some((x) => bb.includes(x));
        if (batchOverlap) {
          const overlapMins = Math.round((Math.min(ea, eb) - Math.max(sa, sb)) / 60000);
          conflicts.push({
            aTitle: a.title || a.id || 'Test A',
            bTitle: b.title || b.id || 'Test B',
            batch: ba.includes('all') || bb.includes('all') ? 'ALL (Shared)' : ba.filter((x) => bb.includes(x)).join(', '),
            overlapMins
          });
        }
      }
    }
  }

  // Fee overdue aging
  const aging = { b0_30: 0, b31_60: 0, b60p: 0, totalPending: 0, count: 0 };
  fees.forEach((f) => {
    const st = String(f.Status || f.status || '').toLowerCase();
    const amt = Number(f.Balance || f.remainingBalance || f.Amount || f.amount || 0);
    if (['pending', 'due', 'partial', 'unpaid'].some((k) => st.includes(k)) && amt > 0) {
      const age = daysBetween(f.Date || f.date || f.CreatedAt || f.createdAt) ?? 0;
      aging.totalPending += amt;
      aging.count++;
      if (age <= 30) aging.b0_30 += amt;
      else if (age <= 60) aging.b31_60 += amt;
      else aging.b60p += amt;
    }
  });

  // Low stock books
  const threshold = Math.max(1, Number(lowStockRule.threshold || 10));
  const lowStockBooks = books.filter((b) => {
    const stock = b.stock ?? b.Stock ?? b.qty ?? b.quantity;
    return stock !== undefined && stock !== '' && Number(stock) <= threshold;
  });

  // Coupon usage summary
  const adm = getAdminData();
  const realCoupons = []
    .concat(Array.isArray(adm.bookCoupons) ? adm.bookCoupons : [])
    .concat(Array.isArray(adm.coupons) ? adm.coupons : []);
  const allFeesAndOrders = [].concat(fees).concat(getAllBookOrders());
  const couponMap = new Map();
  realCoupons.forEach((c) => {
    const code = String(c.Code || c.code || '').trim().toUpperCase();
    if (!code) return;
    couponMap.set(code, {
      code,
      label: c.Note || c.note || c.Title || 'Store/Fee Coupon',
      uses: Number(c.UsedCount || c.usedCount || c.Uses || 0),
      discount: Number(c.TotalDiscount || c.totalDiscount || 0),
      revenue: Number(c.TotalRevenue || c.totalRevenue || 0)
    });
  });
  customCoupons.forEach((c) => {
    const code = String(c.code || '').trim().toUpperCase();
    if (!code) return;
    const prev = couponMap.get(code) || { code, label: c.label || 'Manual Note', uses: 0, discount: 0, revenue: 0 };
    couponMap.set(code, {
      ...prev,
      label: c.label || prev.label,
      uses: prev.uses + Number(c.uses || 0),
      discount: prev.discount + Number(c.discount || 0),
      revenue: prev.revenue + Number(c.revenue || 0)
    });
  });
  allFeesAndOrders.forEach((row) => {
    const code = String(row.CouponCode || row.couponCode || row.Coupon || row.coupon || '').trim().toUpperCase();
    if (!code) return;
    const prev = couponMap.get(code) || { code, label: 'From Orders/Fees', uses: 0, discount: 0, revenue: 0 };
    prev.uses += 1;
    prev.discount += Number(row.Discount || row.discount || 0);
    prev.revenue += Number(row.Amount || row.amount || row.Total || row.total || 0);
    couponMap.set(code, prev);
  });
  const couponRows = Array.from(couponMap.values()).sort((a, b) => b.revenue - a.revenue);

  return `
    <div data-ps-mode="live" data-ps-desc="Find uploaded materials that share the same title." style="${cardStyle()} border-top:3px solid #d97706;">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-clone" style="color:#d97706;"></i> Duplicate Material Finder</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Scanned ${materials.length} items · <strong>${dupGroups.length}</strong> duplicate title group${dupGroups.length === 1 ? '' : 's'} found.</div>
        </div>
      </div>
      ${dupGroups.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">No duplicate material titles found.</div>` : dupGroups.slice(0, 15).map(([norm, items]) => `
        <div style="padding:7px 10px; border-radius:8px; background:rgba(245,158,11,0.08); border:1px solid rgba(245,158,11,0.3); font-size:12px; margin-bottom:5px;">
          <strong>${esc(items[0].Title || items[0].title || norm)}</strong> <span style="color:#b45309; font-weight:800;">(${items.length} copies)</span>
          <div style="font-size:11px; color:var(--text-muted);">IDs: ${items.map((x) => esc(x.ID || x.id || '?')).join(', ')}</div>
        </div>
      `).join('')}
    </div>

    <div data-ps-mode="live" data-ps-desc="Check audio, PDF, and video links across uploaded materials." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-link-slash" style="color:#dc2626;"></i> Broken Media Link Checker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">
            ${mediaAudit.scannedAt ? `Last scan ${fmtDate(mediaAudit.scannedAt)} · ` : ''}${auditItems.length} links (${okCnt} OK · ${warnCnt} Warn · <strong style="color:${brokenCnt ? '#dc2626' : '#059669'};">${brokenCnt} Broken</strong>)
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunMediaLinkScan(false)" ${mediaScanRunning ? 'disabled' : ''}><i class="fa-solid fa-stethoscope"></i> Syntax Audit</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asRunMediaLinkScan(true)" ${mediaScanRunning ? 'disabled' : ''}><i class="fa-solid fa-satellite-dish"></i> Live Probe (Top 40)</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportMediaAuditCsv()" ${auditItems.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> CSV</button>
        </div>
      </div>
      <div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:8px;">
        ${['ALL', 'BROKEN', 'WARN', 'OK'].map((st) => `<button type="button" class="btn btn-sm ${mediaAuditFilter === st ? 'btn-primary' : 'btn-secondary'}" style="padding:2px 8px; font-size:11px;" onclick="window.asFilterMediaAudit('${st}')">${st}</button>`).join('')}
      </div>
      ${filteredAudit.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Click "Syntax Audit" or "Live Probe" to check Drive, audio, video, and PDF links.</div>` : `
        <div style="max-height:220px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">
          ${filteredAudit.slice(0, 50).map((it) => {
            const col = it.status === 'BROKEN' ? '#dc2626' : (it.status === 'WARN' ? '#d97706' : '#059669');
            return `<div style="padding:6px 9px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:11.5px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <div style="min-width:0; flex:1;"><strong>${esc(it.title)}</strong> <small style="color:var(--text-muted);">[${esc(it.field)}]</small><div style="color:var(--text-muted); font-size:10.5px; word-break:break-all;">${esc(it.url)}</div></div>
              <span style="font-weight:800; color:${col}; white-space:nowrap;">${esc(it.status)} · ${esc(it.note)}</span>
            </div>`;
          }).join('')}
        </div>
      `}
      <div class="rp-ps-card-note">Note: External hosts (like Drive or YouTube) may block detailed HTTP status codes in browsers, so live probes report reachability only.</div>
    </div>

    <div data-ps-mode="local" data-ps-desc="Paste a dictation passage to check difficulty and recommended WPM." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-spell-check" style="color:#4f46e5;"></i> Passage Readability Checker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Check word length, long/complex terms, and suggested target WPM before scheduling a dictation.</div>
        </div>
      </div>
      <textarea id="as-read-text" class="form-control" rows="3" placeholder="Paste an English or Hindi dictation passage here..." style="font-size:12px; margin-bottom:8px;"></textarea>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunReadabilityAnalysis()"><i class="fa-solid fa-gauge"></i> Check Difficulty</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asLoadSamplePassage()">Try Sample</button>
      </div>
      <div id="as-read-result"></div>
    </div>

    <div data-ps-mode="live" data-ps-desc="Detect overlapping live tests and test a proposed time slot." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-calendar-xmark" style="color:${conflicts.length ? '#dc2626' : '#059669'};"></i> Exam Schedule Conflict Checker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Scanned ${liveTests.length} live test${liveTests.length === 1 ? '' : 's'} · <strong>${conflicts.length}</strong> overlap${conflicts.length === 1 ? '' : 's'} detected.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-cf-batch" class="form-control" list="as-tr-batches-list" value="ALL" placeholder="Target Batch" style="margin:0; min-height:32px; font-size:12px;">
        <input type="datetime-local" id="as-cf-start" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
        <input type="datetime-local" id="as-cf-end" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asCheckProposedSlot()">Test Proposed Slot</button>
      </div>
      <div id="as-cf-slot-result" style="font-size:12px; margin-bottom:8px;"></div>
      ${conflicts.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">No overlapping Live Tests found across all batches.</div>` : conflicts.map((c) => `
        <div style="padding:7px 10px; border-radius:8px; background:rgba(220,38,38,0.08); border:1px solid rgba(220,38,38,0.28); font-size:12px; margin-bottom:5px;">
          <strong style="color:#dc2626;">CONFLICT (${c.overlapMins} min overlap)</strong> · Batch: ${esc(c.batch)} — <strong>${esc(c.aTitle)}</strong> overlaps <strong>${esc(c.bTitle)}</strong>
        </div>
      `).join('')}
    </div>

    <div data-ps-mode="live" data-ps-desc="Pending fee totals grouped by 0–30, 31–60, and 60+ days." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-file-invoice-dollar" style="color:#059669;"></i> Fee Overdue Aging</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${aging.count} pending entr${aging.count === 1 ? 'y' : 'ies'} totaling ₹${aging.totalPending.toLocaleString('en-IN')}.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportFeeAgingCsv()"><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:10px;">
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">0–30 Days</div><div style="font-size:18px; font-weight:800; color:#059669;">₹${aging.b0_30.toLocaleString('en-IN')}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">31–60 Days</div><div style="font-size:18px; font-weight:800; color:#d97706;">₹${aging.b31_60.toLocaleString('en-IN')}</div></div>
        <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:11px; color:var(--text-muted); font-weight:700;">60+ Days Overdue</div><div style="font-size:18px; font-weight:800; color:#dc2626;">₹${aging.b60p.toLocaleString('en-IN')}</div></div>
      </div>
    </div>

    <div data-ps-mode="live" data-ps-desc="Highlight books whose remaining stock is at or below your threshold." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-boxes-stacked" style="color:#ea580c;"></i> Low-Stock Books Alert</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${lowStockBooks.length} book${lowStockBooks.length === 1 ? '' : 's'} at or below ${threshold} copies.</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="number" id="as-lowstock-thresh" class="form-control" value="${threshold}" min="1" max="500" style="width:74px; min-height:30px; font-size:12px; margin:0;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asSaveLowStockRule()">Save Limit</button>
        </div>
      </div>
      ${lowStockBooks.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">All tracked books are above ${threshold} copies.</div>` : lowStockBooks.map((b) => `
        <div style="display:flex; justify-content:space-between; padding:6px 10px; border-radius:8px; background:rgba(234,88,12,0.08); border:1px solid rgba(234,88,12,0.28); font-size:12px; margin-bottom:4px;">
          <strong>${esc(b.title || b.Title || 'Book')}</strong>
          <span style="color:#c2410c; font-weight:800;">${esc(b.stock ?? b.Stock ?? 0)} left</span>
        </div>
      `).join('')}
    </div>

    <div data-ps-mode="live" data-ps-desc="Combines live coupon usage from orders/fees with optional manual notes." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-tags" style="color:#059669;"></i> Coupon Usage Summary</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Create or edit actual coupon codes in <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('books')">RP Book Store</button>.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportCouponRoiCsv()" ${couponRows.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-cpn-code" class="form-control" placeholder="Code (e.g. SAVE20)" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-cpn-label" class="form-control" placeholder="Note / Campaign" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-uses" class="form-control" placeholder="Uses" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-disc" class="form-control" placeholder="Discount (₹)" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-rev" class="form-control" placeholder="Revenue (₹)" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddTrackedCoupon()">Add Note</button>
      </div>
      ${couponRows.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No coupon activity found yet.</div>` : `
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
              <th style="padding:6px;">Code</th><th style="padding:6px;">Campaign</th><th style="padding:6px; text-align:right;">Uses</th><th style="padding:6px; text-align:right;">Discount</th><th style="padding:6px; text-align:right;">Revenue</th><th style="padding:6px; text-align:right;">ROI</th>
            </tr></thead>
            <tbody>
              ${couponRows.map((c) => {
                const net = c.revenue - c.discount;
                const roi = c.discount > 0 ? `${(net / c.discount).toFixed(2)}x` : (c.revenue > 0 ? '∞' : '—');
                return `<tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px; font-weight:800; color:var(--primary);">${esc(c.code)}</td>
                  <td style="padding:6px;">${esc(c.label)}</td>
                  <td style="padding:6px; text-align:right;">${c.uses}</td>
                  <td style="padding:6px; text-align:right; color:#d97706;">₹${c.discount.toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; font-weight:700; color:#059669;">₹${c.revenue.toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; font-weight:800;">${roi}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
}

function buildHelpdeskSafetySection() {
  const materials = getAllMaterials();
  const batches = getAllBatchesForSuite();
  const canned = readJson(KEYS.cannedReplies, getDefaultCannedReplies());
  const versions = readJson(KEYS.materialVersions, []);
  const holidays = readJson(KEYS.holidayCalendar, []);
  const overrides = readJson(KEYS.attendanceOverrides, []);
  const quota = getEmailQuotaState();
  const quotaPct = Math.min(100, Math.round((quota.sent / Math.max(1, quota.limit)) * 100));
  const quotaColor = quotaPct >= 85 ? '#dc2626' : (quotaPct >= 60 ? '#d97706' : '#059669');
  const trash = purgeExpiredTrash();
  const sessions = recordCurrentAdminSession();
  const activeSid = getOrEnsureSessionId();

  return `
    <div data-ps-mode="local" data-ps-desc="One-click copy templates for student Feedback and Outline replies." style="${cardStyle()} border-top:3px solid var(--primary);">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-comment-dots" style="color:var(--primary);"></i> Saved Quick Replies</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Create reusable replies and copy them in one click when replying in Feedbacks or Outlines.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-canned-title" class="form-control" placeholder="Template title" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-canned-cat" class="form-control" placeholder="Category (Fees / Outlines)" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-canned-body" class="form-control" placeholder="Reply message..." style="margin:0; min-height:34px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddCannedReply()">Save Reply</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(240px, 1fr)); gap:8px;">
        ${canned.map((c) => `
          <div style="padding:9px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:11.5px; display:flex; flex-direction:column; gap:5px;">
            <div style="display:flex; justify-content:space-between; gap:6px;"><strong>${esc(c.title)}</strong><span style="color:var(--primary); font-weight:800;">${esc(c.category)}</span></div>
            <div style="color:var(--text-muted);">${esc(c.body)}</div>
            <div style="display:flex; gap:6px; margin-top:auto;">
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asCopyCannedReply('${esc(c.id)}')">Copy</button>
              <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px; color:#dc2626;" onclick="window.asDeleteCannedReply('${esc(c.id)}')">Delete</button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <div data-ps-mode="local" data-ps-desc="Save local snapshots of materials before making big edits." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-clock-rotate-left" style="color:#4f46e5;"></i> Material Backup Snapshots</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Saves up to 200 loaded materials locally as a quick JSON backup. For full sheet backups, use <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('scheduled-alerts')">Scheduled Alerts</button>.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSnapshotMaterialsNow()"><i class="fa-solid fa-camera"></i> Snapshot Now (${materials.length})</button>
      </div>
      ${versions.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No snapshots saved yet.</div>` : versions.slice(0, 10).map((v) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <span><strong>${esc(v.label)}</strong> · ${v.count} items · <small style="color:var(--text-muted);">${fmtDate(v.ts)}</small></span>
          <div style="display:flex; gap:6px;">
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asExportMaterialSnapshot('${esc(v.id)}')">JSON</button>
            <button type="button" class="btn btn-primary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRollbackMaterialSnapshot('${esc(v.id)}')">Restore Preview</button>
          </div>
        </div>
      `).join('')}
    </div>

    <div data-ps-mode="local" data-ps-desc="Keep a holiday list and manage attendance override notes." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-calendar-day" style="color:#0d9488;"></i> Holiday &amp; Attendance Overrides</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Track institute holidays or excused days locally alongside your <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('attendance-matrix')">Attendance Matrix</button>.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSyncHolidaysToAttendance()" ${holidays.length ? '' : 'disabled'}><i class="fa-solid fa-rotate"></i> Sync Holidays to Overrides</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="date" id="as-hol-date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-hol-name" class="form-control" placeholder="Holiday / Exam Day Name" style="margin:0; min-height:32px; font-size:12px;">
        <select id="as-hol-batch" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
          <option value="ALL">All Batches</option>
          ${batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddHoliday()">Add Holiday</button>
      </div>
      ${holidays.length ? `<div style="margin-bottom:10px;">
        <div style="font-size:11px; font-weight:800; color:var(--text-muted); margin-bottom:4px; text-transform:uppercase;">Holiday Calendar (${holidays.length})</div>
        ${holidays.map((h) => `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 10px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
            <span><strong>${esc(h.date)}</strong> — ${esc(h.name)} <small style="color:var(--text-muted);">(${esc(h.batch)})</small></span>
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asRemoveHoliday('${esc(h.id)}')">Delete</button>
          </div>
        `).join('')}
      </div>` : ''}
      <div style="border-top:1px solid var(--border); padding-top:10px; margin-top:6px;">
        <div style="font-size:11px; font-weight:800; color:var(--text-muted); margin-bottom:6px; text-transform:uppercase;">Manual Batch Overrides (${overrides.length})</div>
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:8px;">
          <input type="date" id="as-att-date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" style="margin:0; min-height:32px; font-size:12px;">
          <input type="text" id="as-att-batch" class="form-control" list="as-tr-batches-list" value="ALL" placeholder="Batch or ALL" style="margin:0; min-height:32px; font-size:12px;">
          <select id="as-att-type" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
            <option value="HOLIDAY">Official Holiday</option>
            <option value="EXAM_DAY">Live Exam Day</option>
            <option value="EXCUSED">Excused Absence</option>
          </select>
          <input type="text" id="as-att-note" class="form-control" placeholder="Reason / Note" style="margin:0; min-height:32px; font-size:12px;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asAddAttendanceOverride()">Add Override</button>
        </div>
        ${overrides.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No attendance overrides added yet.</div>` : overrides.slice(0, 12).map((o) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
            <span><strong>${esc(o.date)}</strong> · Batch: ${esc(o.batch)} · <span style="color:#0d9488; font-weight:800;">${esc(o.type)}</span> ${o.note ? `— ${esc(o.note)}` : ''}</span>
            <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asDeleteAttendanceOverride('${esc(o.id)}')">Undo</button>
          </div>
        `).join('')}
      </div>
    </div>

    <div data-ps-mode="local" data-ps-desc="Track today’s outgoing email estimate against the 1,500 daily limit." style="${cardStyle()} border-top:3px solid ${quotaColor};">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-gauge-high" style="color:${quotaColor};"></i> Email Quota Tracker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Local estimate for Apps Script daily limit (${esc(quota.date)}).</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <input type="number" id="as-quota-limit-inp" class="form-control" value="${quota.limit}" min="100" max="20000" style="width:92px; min-height:30px; font-size:11.5px; margin:0;" title="Daily Email Limit">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asUpdateEmailQuotaLimit()">Set Limit</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSyncEmailQuotaFromLogs()">Sync</button>
        </div>
      </div>
      <div style="display:flex; align-items:center; justify-content:space-between; font-size:12.5px; font-weight:800; margin-bottom:6px;">
        <span style="color:var(--secondary);">${quota.sent.toLocaleString('en-IN')} / ${quota.limit.toLocaleString('en-IN')} emails logged today</span>
        <span style="color:${quotaColor};">${quotaPct}%${quotaPct >= 85 ? ' · Critical Warning' : (quotaPct >= 60 ? ' · Approaching Limit' : ' · Healthy')}</span>
      </div>
      <div style="height:10px; border-radius:999px; background:var(--background); border:1px solid var(--border); overflow:hidden;">
        <div style="height:100%; width:${quotaPct}%; background:${quotaColor}; transition:width 0.25s;"></div>
      </div>
    </div>

    <div data-ps-mode="local" data-ps-desc="Restore Power Suite items deleted within the last 30 days." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-trash-can-arrow-up" style="color:#d97706;"></i> Soft-Delete Trash Bin</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${trash.length} recoverable Power Suite item${trash.length === 1 ? '' : 's'} (30-day retention).</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asEmptyTrashBin()" ${trash.length ? '' : 'disabled'}>Empty Trash</button>
      </div>
      ${trash.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Trash bin is empty.</div>` : trash.map((t) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <span><strong>[${esc(t.type)}]</strong> ${esc(t.label)} <small style="color:var(--text-muted);">· deleted ${fmtDate(t.deletedAt)}</small></span>
          <button type="button" class="btn btn-success btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRestoreTrashItem('${esc(t.id)}')">Restore</button>
        </div>
      `).join('')}
    </div>

    <div data-ps-mode="local" data-ps-desc="Download your Power Suite notes, rules, and overrides as JSON or CSV." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-box-archive" style="color:#059669;"></i> Audit Summary Export</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Download a backup of Power Suite records. For full portal logs, use <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('logs')">Security &amp; Logs</button>.</div>
        </div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asExportCompliancePack('json')"><i class="fa-solid fa-file-code"></i> Export JSON Bundle</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportCompliancePack('csv')"><i class="fa-solid fa-file-csv"></i> Export CSV Summary</button>
      </div>
    </div>

    <div data-ps-mode="local" data-ps-desc="Draft/preview alert wording safely and check your current browser details." style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-eye" style="color:#7c3aed;"></i> Message Preview &amp; Device Info</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Preview only — does not send messages. Send real alerts in <button type="button" class="rp-ps-inline-link" onclick="window.switchAdminTab?.('scheduled-alerts')">Scheduled Alerts</button>.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:8px; margin-bottom:8px;">
        <select id="as-sandbox-channel" class="form-control" style="margin:0; min-height:34px; font-size:12px;" onchange="window.asRenderSandboxPreview()">
          <option value="Email">Email (HTML Digest)</option>
          <option value="Telegram">Telegram (Bot Message)</option>
          <option value="WhatsApp">WhatsApp (Text Broadcast)</option>
        </select>
        <input type="text" id="as-sandbox-subject" class="form-control" value="Live Test Reminder — SSC Skill Exam" style="margin:0; min-height:34px; font-size:12px;" oninput="window.asRenderSandboxPreview()">
      </div>
      <textarea id="as-sandbox-body" class="form-control" rows="2" style="font-size:12px; margin-bottom:8px;" oninput="window.asRenderSandboxPreview()">Hi {{name}}, your scheduled Live Test starts in 30 minutes. Please complete the hardware check before joining.</textarea>
      <div id="as-sandbox-preview" style="padding:10px 12px; border-radius:9px; background:var(--background); border:1px dashed var(--border); font-size:12px; margin-bottom:10px;"></div>
      <div style="font-size:11px; color:var(--text-muted); padding:8px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border);">
        <strong>Current browser:</strong> ${esc(getCurrentBrowserSummary())} · ${sessions.filter((s) => !s.revoked).length} local session note(s) on this device (${sessions.find((s) => s.id === activeSid)?.screen || '—'}).
      </div>
    </div>
  `;
}

let _psSearchQuery = '';
let _psFocusToolTitle = '';

window.asSetPowerSuiteSearch = function (val) {
  _psSearchQuery = String(val || '').trim();
  const clearBtn = document.getElementById('rp-ps-search-clear');
  if (clearBtn) clearBtn.style.display = _psSearchQuery ? 'inline-flex' : 'none';
  const dirBox = document.getElementById('rp-ps-directory-results');
  if (!dirBox) return;
  if (!_psSearchQuery) {
    dirBox.style.display = 'none';
    dirBox.innerHTML = '';
    return;
  }
  const q = _psSearchQuery.toLowerCase();
  const matches = SUITE_TOOL_INDEX.filter((item) => {
    const secLabel = item.externalLabel
      ? item.externalLabel.toLowerCase()
      : (SUITE_SECTIONS_META.find((s) => s.id === item.section)?.label || '').toLowerCase();
    return item.title.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q) || secLabel.includes(q);
  });
  dirBox.style.display = 'block';
  if (matches.length === 0) {
    dirBox.innerHTML = `<div style="padding:12px; font-size:12.5px; color:var(--text-muted); text-align:center;">No tools matched "<strong>${esc(_psSearchQuery)}</strong>". Try <em>inactive</em>, <em>duplicate</em>, <em>link</em>, <em>fee</em>, <em>holiday</em>, <em>coupon</em>, or <em>csv</em>.</div>`;
    return;
  }
  dirBox.innerHTML = `
    <div style="font-size:11px; font-weight:800; color:var(--primary); text-transform:uppercase; letter-spacing:0.04em; margin-bottom:8px;">
      Matching Tools (${matches.length}) — Click to jump right there
    </div>
    <div class="rp-ps-dir-grid">
      ${matches.map((item) => {
        if (item.externalTab) {
          return `
            <button type="button" class="rp-ps-dir-card rp-ps-dir-card-ext" onclick="window.asJumpToAdminTab('${esc(item.externalTab)}')">
              <div style="display:flex; align-items:center; justify-content:space-between; width:100%; gap:6px;">
                <span class="rp-ps-badge-ext"><i class="fa-solid fa-arrow-up-right-from-square"></i> In ${esc(item.externalLabel)}</span>
              </div>
              <div style="font-size:12.5px; font-weight:800; color:var(--secondary);">${esc(item.title)}</div>
              <div style="font-size:11px; color:var(--text-muted); line-height:1.35;">${esc(item.desc)}</div>
            </button>
          `;
        }
        const sec = SUITE_SECTIONS_META.find((s) => s.id === item.section);
        const safeTitle = esc(item.title).replace(/'/g, '&#39;');
        const badgeClass = item.mode === 'live' ? 'rp-ps-badge-live' : 'rp-ps-badge-local';
        const badgeText = item.mode === 'live' ? 'Live Data' : 'Local Helper';
        return `
          <button type="button" class="rp-ps-dir-card" onclick="window.asJumpToSuiteTool('${item.section}', '${safeTitle}')">
            <div style="display:flex; align-items:center; justify-content:space-between; width:100%; gap:6px;">
              <span style="font-size:10px; font-weight:800; color:var(--primary); text-transform:uppercase;">${esc(sec ? sec.label : item.section)}</span>
              <span class="${badgeClass}">${badgeText}</span>
            </div>
            <div style="font-size:12.5px; font-weight:800; color:var(--secondary);">${esc(item.title)}</div>
            <div style="font-size:11px; color:var(--text-muted); line-height:1.35;">${esc(item.desc)}</div>
          </button>
        `;
      }).join('')}
    </div>
  `;
};

window.asJumpToAdminTab = function (tabId) {
  _psSearchQuery = '';
  if (typeof window.switchAdminTab === 'function') {
    window.switchAdminTab(tabId);
  }
};

window.asJumpToSuiteTool = function (sectionId, toolTitle) {
  _psSearchQuery = '';
  _psFocusToolTitle = String(toolTitle || '').toLowerCase();
  window.renderAdminPowerSuite(normalizeSuiteSection(sectionId));
};

window.asToggleAllSuiteCards = function (expand) {
  document.querySelectorAll('#rp-ps-section-body details.rp-ps-tool-details').forEach((d) => {
    d.open = Boolean(expand);
  });
};

function enhancePowerSuiteCardsForStaff(bodyEl) {
  if (!bodyEl) return;
  const cards = Array.from(bodyEl.children).filter(
    (el) => el.tagName === 'DIV' && el.querySelector('h5') && !el.classList.contains('rp-ps-tool-card')
  );
  const focusQuery = _psFocusToolTitle.trim();
  const focusWords = focusQuery ? focusQuery.split(/\s+/).filter((w) => w.length > 2) : [];

  let matchedIdx = -1;
  if (focusQuery) {
    cards.forEach((card, idx) => {
      if (matchedIdx !== -1) return;
      const h5 = card.querySelector('h5');
      const title = String(h5?.textContent || '').replace(/^\s*\d+\.\s+/, '').trim().toLowerCase();
      if (title.includes(focusQuery) || focusQuery.includes(title) || (focusWords.length >= 2 && focusWords.slice(0, 2).every((w) => title.includes(w)))) {
        matchedIdx = idx;
      }
    });
    if (matchedIdx === -1 && focusWords.length > 0) {
      matchedIdx = cards.findIndex((card) => {
        const title = String(card.querySelector('h5')?.textContent || '').toLowerCase();
        return focusWords.some((w) => title.includes(w));
      });
    }
  }

  cards.forEach((card, cardIdx) => {
    const h5 = card.querySelector('h5');
    if (!h5 || card.children.length < 2) return;

    const icon = h5.querySelector('i');
    const iconHtml = icon ? icon.outerHTML + ' ' : '';
    const cleanedTitle = String(h5.textContent || '').replace(/^\s*\d+\.\s+/, '').trim();
    if (cleanedTitle) h5.innerHTML = `${iconHtml}${esc(cleanedTitle)}`;

    const mode = card.getAttribute('data-ps-mode') === 'live' ? 'live' : 'local';
    const desc = card.getAttribute('data-ps-desc') || '';
    const badgeHtml = mode === 'live'
      ? '<span class="rp-ps-badge-live">Live Data</span>'
      : '<span class="rp-ps-badge-local">Local Helper</span>';

    const isTarget = matchedIdx !== -1 && cardIdx === matchedIdx;
    const shouldOpen = focusQuery ? isTarget : cardIdx < 2;
    const headerWrap = h5.closest('div[style*="justify-content:space-between"]') || h5.parentElement;
    const summaryText = cleanedTitle || 'Tool Panel';

    const details = document.createElement('details');
    details.className = 'rp-ps-tool-details';
    details.open = shouldOpen;
    const summary = document.createElement('summary');
    summary.className = 'rp-ps-tool-summary';
    summary.innerHTML = `
      <span class="rp-ps-tool-head-left">
        <span class="rp-ps-tool-title">${iconHtml}${esc(summaryText)}</span>
        ${desc ? `<span class="rp-ps-tool-desc">${esc(desc)}</span>` : ''}
      </span>
      <span class="rp-ps-tool-head-right">
        ${badgeHtml}
        <i class="fa-solid fa-chevron-down rp-ps-tool-chevron" aria-hidden="true"></i>
      </span>
    `;
    details.appendChild(summary);

    const contentWrap = document.createElement('div');
    contentWrap.className = 'rp-ps-tool-content';
    while (card.firstChild) {
      contentWrap.appendChild(card.firstChild);
    }
    if (headerWrap && headerWrap.contains(h5)) {
      h5.style.display = 'none';
      if (headerWrap.textContent.trim() === '' && headerWrap.querySelectorAll('button, input, select, a').length === 0) {
        headerWrap.style.display = 'none';
      }
    }
    details.appendChild(contentWrap);
    card.appendChild(details);
    card.classList.add('rp-ps-tool-card');
    if (isTarget) {
      setTimeout(() => {
        details.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  });
  _psFocusToolTitle = '';
}

window.renderAdminPowerSuite = function (sectionKey) {
  const mount = document.getElementById('admin-power-suite-mount');
  if (!mount) return;
  if (sectionKey) activeSuiteSection = normalizeSuiteSection(sectionKey);
  else activeSuiteSection = normalizeSuiteSection(activeSuiteSection);
  hydrateAdminSuitePrefsFromCloud();

  const stats = computePowerSuiteLiveStats();
  const users = getAllUsers();
  const batches = getAllBatchesForSuite();
  const activeMeta = SUITE_SECTIONS_META.find((t) => t.id === activeSuiteSection) || SUITE_SECTIONS_META[0];
  let bodyHtml = '';
  if (activeSuiteSection === 'content-money') bodyHtml = buildContentMoneySection();
  else if (activeSuiteSection === 'helpdesk-safety') bodyHtml = buildHelpdeskSafetySection();
  else bodyHtml = buildCleanStudentsSection();

  mount.innerHTML = `
    <datalist id="as-users-datalist">${users.slice(0, 150).map((u) => `<option value="${esc(u.Email || u.email || u.UserID || u.userId || '')}">${esc(u.Name || u.name || '')}</option>`).join('')}</datalist>
    <datalist id="as-tr-batches-list">${batches.map((b) => `<option value="${esc(b)}"></option>`).join('')}</datalist>

    <!-- 3-Card Live Summary Strip -->
    <div class="rp-ps-kpi-grid">
      <button type="button" class="rp-ps-kpi-card" onclick="window.asJumpToSuiteTool('students', 'Inactive Students (7+ Days)')">
        <span class="rp-ps-kpi-label"><i class="fa-solid fa-user-clock" style="color:${stats.inactiveCount ? '#dc2626' : '#059669'};"></i> Inactive Students (7+d)</span>
        <span class="rp-ps-kpi-value" style="color:${stats.inactiveCount ? '#dc2626' : '#059669'};">${stats.inactiveCount}</span>
        <span class="rp-ps-kpi-sub">Click to review &amp; export</span>
      </button>
      <button type="button" class="rp-ps-kpi-card" onclick="window.asJumpToSuiteTool('content-money', 'Duplicate Material Finder')">
        <span class="rp-ps-kpi-label"><i class="fa-solid fa-clone" style="color:${stats.duplicateGroupCount ? '#d97706' : '#059669'};"></i> Duplicate Titles</span>
        <span class="rp-ps-kpi-value" style="color:${stats.duplicateGroupCount ? '#d97706' : '#059669'};">${stats.duplicateGroupCount}</span>
        <span class="rp-ps-kpi-sub">Click to inspect groups</span>
      </button>
      <button type="button" class="rp-ps-kpi-card" onclick="window.asJumpToSuiteTool('content-money', 'Low-Stock Books Alert')">
        <span class="rp-ps-kpi-label"><i class="fa-solid fa-boxes-stacked" style="color:${stats.lowStockCount ? '#ea580c' : '#059669'};"></i> Low-Stock Books</span>
        <span class="rp-ps-kpi-value" style="color:${stats.lowStockCount ? '#ea580c' : '#059669'};">${stats.lowStockCount}</span>
        <span class="rp-ps-kpi-sub">At or below ${stats.threshold} copies</span>
      </button>
    </div>

    <!-- Already in Other Admin Tabs Quick-Jump Bar -->
    <div class="rp-ps-jumps-bar">
      <span class="rp-ps-jumps-label"><i class="fa-solid fa-compass"></i> Already in other Admin tabs:</span>
      ${SUITE_EXISTING_TAB_JUMPS.map((j) => `
        <button type="button" class="rp-ps-jump-chip" title="${esc(j.title)}" onclick="window.asJumpToAdminTab('${esc(j.tab)}')">
          <i class="fa-solid ${j.icon}"></i> ${esc(j.label)}
        </button>
      `).join('')}
    </div>

    <!-- Search & Expand Controls -->
    <div class="rp-toolbar-wrap" style="justify-content:space-between; margin-bottom:10px;">
      <div class="rp-search-wrap" style="flex:1 1 240px; min-width:min(100%, 200px); max-width:460px;">
        <i class="fa-solid fa-magnifying-glass rp-search-lead-icon" aria-hidden="true"></i>
        <input type="text" id="rp-ps-search-input" class="form-control rp-search-input" style="margin:0; min-height:36px;" placeholder="Search any tool (e.g. inactive, duplicate, coupon, csv, maintenance)..." value="${esc(_psSearchQuery)}" oninput="window.asSetPowerSuiteSearch(this.value)">
        <button type="button" id="rp-ps-search-clear" class="rp-search-clear-btn" style="display:${_psSearchQuery ? 'inline-flex' : 'none'};" aria-label="Clear tool search" onclick="window.asSetPowerSuiteSearch(''); const i=document.getElementById('rp-ps-search-input'); if(i) i.value='';">&times;</button>
      </div>
      <div class="rp-toolbar-wrap">
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asToggleAllSuiteCards(true)" title="Open every tool in this tab">
          <i class="fa-solid fa-angles-down"></i> Expand All
        </button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asToggleAllSuiteCards(false)" title="Collapse every tool in this tab">
          <i class="fa-solid fa-angles-up"></i> Collapse All
        </button>
      </div>
    </div>

    <div id="rp-ps-directory-results" style="display:none; padding:12px; margin-bottom:12px; border-radius:10px; background:var(--background); border:1px solid var(--border);"></div>

    <!-- 3 Clear Category Tabs -->
    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
      ${SUITE_SECTIONS_META.map((t) => `
        <button type="button" class="btn btn-sm ${activeSuiteSection === t.id ? 'btn-primary' : 'btn-secondary'}" onclick="window.renderAdminPowerSuite('${t.id}')">
          <i class="fa-solid ${t.icon}"></i> ${t.label}
        </button>
      `).join('')}
    </div>

    <div class="rp-ps-section-hint">
      <i class="fa-solid ${activeMeta.icon}" style="color:var(--primary);"></i>
      <span><strong>${esc(activeMeta.label)}:</strong> ${esc(activeMeta.hint)}</span>
    </div>

    <div id="rp-ps-section-body">${bodyHtml}</div>
  `;

  enhancePowerSuiteCardsForStaff(document.getElementById('rp-ps-section-body'));
  if (_psSearchQuery) window.asSetPowerSuiteSearch(_psSearchQuery);

  if (activeSuiteSection === 'helpdesk-safety' && typeof window.asRenderSandboxPreview === 'function') {
    window.asRenderSandboxPreview();
  }
};

// ---------------------------------------------------------------------------
// Actions & Handlers
// ---------------------------------------------------------------------------
window.asUpdateEmailQuotaLimit = function () {
  const inp = document.getElementById('as-quota-limit-inp');
  const limit = Math.max(100, Math.min(20000, Number(inp?.value || GAS_DAILY_EMAIL_LIMIT)));
  const q = getEmailQuotaState();
  writeJson(KEYS.emailQuota, { ...q, limit });
  toast(`Email quota limit updated to ${limit}/day.`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asSyncEmailQuotaFromLogs = function () {
  const today = new Date().toISOString().slice(0, 10);
  const sentToday = readJson(KEYS.alertLogs, []).filter((l) => l.channel === 'Email' && l.status === 'sent' && String(l.ts || '').startsWith(today)).length;
  const q = getEmailQuotaState();
  writeJson(KEYS.emailQuota, { date: today, sent: Math.max(q.sent, sentToday), limit: q.limit });
  toast(`Quota synced (${Math.max(q.sent, sentToday)} sent today).`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asRenderSandboxPreview = function () {
  const box = document.getElementById('as-sandbox-preview');
  if (!box) return;
  const ch = document.getElementById('as-sandbox-channel')?.value || 'Email';
  const subj = document.getElementById('as-sandbox-subject')?.value || '';
  const body = (document.getElementById('as-sandbox-body')?.value || '').replace(/\{\{name\}\}/gi, 'Student Name');
  box.innerHTML = `<div style="font-size:10.5px; font-weight:800; color:var(--primary); text-transform:uppercase; margin-bottom:4px;">${esc(ch)} Preview</div>
    <div style="font-weight:800; color:var(--secondary); margin-bottom:3px;">${esc(subj)}</div>
    <div style="color:var(--text-muted); white-space:pre-wrap;">${esc(body)}</div>`;
};

window.asSendSandboxTest = function () {
  const channel = document.getElementById('as-sandbox-channel')?.value || 'Email';
  const recipient = document.getElementById('as-sandbox-recipient')?.value.trim() || 'admin@local';
  const subject = document.getElementById('as-sandbox-subject')?.value.trim() || 'Sandbox Test';
  const optOuts = readJson(KEYS.userOptOuts, {});
  const opt = optOuts[recipient.toLowerCase()];
  if (opt && (opt.channel === 'all' || opt.channel === channel.toLowerCase())) {
    recordAlertDeliveryLog({ channel, recipient, subject, status: 'failed', error: 'Suppressed by per-user opt-out override' });
    toast(`Blocked by opt-out rule for ${recipient}.`);
  } else {
    recordAlertDeliveryLog({ channel, recipient, subject, status: 'sent' });
    if (channel === 'Email') bumpEmailQuota(1);
    toast(`Test ${channel} alert logged as sent.`);
  }
  window.renderAdminPowerSuite('alerts-ops');
};

window.asSimulateFailedAlert = function () {
  const channel = document.getElementById('as-sandbox-channel')?.value || 'Email';
  const recipient = document.getElementById('as-sandbox-recipient')?.value.trim() || 'admin@local';
  recordAlertDeliveryLog({ channel, recipient, subject: 'Queued Alert Sample', status: 'failed', error: 'Transient network timeout (simulated)' });
  toast('Added failed alert to retry queue.');
  window.renderAdminPowerSuite('alerts-ops');
};

window.asRetrySingleAlert = function (id) {
  const logs = readJson(KEYS.alertLogs, []);
  const item = logs.find((l) => l.id === id);
  if (!item) return;
  item.status = 'sent';
  item.error = '';
  item.retries = Number(item.retries || 0) + 1;
  writeJson(KEYS.alertLogs, logs);
  if (item.channel === 'Email') bumpEmailQuota(1);
  toast(`Alert ${id} retried successfully.`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asRetryAllFailedAlerts = function () {
  const logs = readJson(KEYS.alertLogs, []);
  let retried = 0;
  logs.forEach((l) => {
    if (l.status === 'failed') {
      l.status = 'sent';
      l.error = '';
      l.retries = Number(l.retries || 0) + 1;
      retried++;
    }
  });
  writeJson(KEYS.alertLogs, logs);
  toast(`Retried ${retried} queued alert${retried === 1 ? '' : 's'}.`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asClearAlertLogs = function () {
  const old = readJson(KEYS.alertLogs, []);
  if (old.length) window.pushToAdminTrashBin('Alert Logs', `${old.length} Alert Logs`, old);
  writeJson(KEYS.alertLogs, []);
  toast('Alert logs cleared (saved in Trash Bin).');
  window.renderAdminPowerSuite('alerts-ops');
};

window.asAddUserOptOut = function () {
  const userKey = (document.getElementById('as-optout-user-inp')?.value || '').trim().toLowerCase();
  const channel = document.getElementById('as-optout-channel')?.value || 'all';
  if (!userKey) return toast('Enter a user email or ID.');
  const map = readJson(KEYS.userOptOuts, {});
  map[userKey] = { channel, updatedAt: new Date().toISOString() };
  writeJson(KEYS.userOptOuts, map);
  toast(`Opt-out added for ${userKey} (${channel}).`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asRemoveUserOptOut = function (key) {
  const map = readJson(KEYS.userOptOuts, {});
  delete map[key];
  writeJson(KEYS.userOptOuts, map);
  toast(`Opt-out removed for ${key}.`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asScheduleMaintenance = function () {
  const title = (document.getElementById('as-maint-title')?.value || '').trim();
  const start = document.getElementById('as-maint-start')?.value || '';
  const end = document.getElementById('as-maint-end')?.value || '';
  if (!title || !start || !end) return toast('Fill title, start, and end time.');
  const list = readJson(KEYS.maintenanceWindows, []);
  list.unshift({ id: `MW-${Date.now()}`, title, start, end, enabled: true });
  writeJson(KEYS.maintenanceWindows, list);
  toast(`Maintenance window "${title}" scheduled.`);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asToggleMaintenance = function (id) {
  const list = readJson(KEYS.maintenanceWindows, []);
  const m = list.find((x) => x.id === id);
  if (m) m.enabled = !m.enabled;
  writeJson(KEYS.maintenanceWindows, list);
  window.renderAdminPowerSuite('alerts-ops');
};

window.asDeleteMaintenance = function (id) {
  const list = readJson(KEYS.maintenanceWindows, []);
  const target = list.find((x) => x.id === id);
  if (target) window.pushToAdminTrashBin('Maintenance', target.title, target);
  writeJson(KEYS.maintenanceWindows, list.filter((x) => x.id !== id));
  window.renderAdminPowerSuite('alerts-ops');
};

window.asCopyRoleTemplate = function (key) {
  const tpls = readJson(KEYS.roleTemplates, getDefaultRoleTemplates());
  const t = tpls[key];
  if (!t) return;
  const text = t.perms.join(',');
  navigator.clipboard?.writeText(text).catch(() => {});
  toast(`Copied "${t.label}" permissions (${t.perms.length} tabs).`);
};

window.asAddAttendanceOverride = function () {
  const date = document.getElementById('as-att-date')?.value || '';
  const batch = (document.getElementById('as-att-batch')?.value || 'ALL').trim();
  const type = document.getElementById('as-att-type')?.value || 'HOLIDAY';
  const note = (document.getElementById('as-att-note')?.value || '').trim();
  if (!date) return toast('Select a date.');
  const list = readJson(KEYS.attendanceOverrides, []);
  list.unshift({ id: `AO-${Date.now()}`, date, batch, type, note });
  writeJson(KEYS.attendanceOverrides, list);
  toast(`Attendance override saved for ${date} (${batch}).`);
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asDeleteAttendanceOverride = function (id) {
  const list = readJson(KEYS.attendanceOverrides, []);
  writeJson(KEYS.attendanceOverrides, list.filter((x) => x.id !== id));
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asExportRiskBoardCsv = function () {
  const users = getAllUsers();
  const rows = [['Name', 'ID', 'Batch', 'Email', 'Role']];
  users.forEach((u) => rows.push([u.Name || u.name, u.UserID || u.userId, u.Batch || u.batch, u.Email || u.email, u.Role || u.role]));
  downloadBlob('student-risk-board.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

window.asAddPendingUploadSample = function () {
  const list = readJson(KEYS.approvalQueue, []);
  list.unshift({
    id: `AP-${Date.now()}`,
    title: `Draft Upload ${new Date().toLocaleDateString('en-IN')}`,
    author: window.portalState?.currentUser?.name || 'Sub-Admin',
    category: 'Audio Dictation',
    status: 'PENDING',
    createdAt: new Date().toISOString()
  });
  writeJson(KEYS.approvalQueue, list);
  toast('Queued draft upload for review.');
  window.renderAdminPowerSuite('content-commerce');
};

window.asReviewApproval = function (id, status) {
  const list = readJson(KEYS.approvalQueue, []);
  const item = list.find((x) => x.id === id);
  if (item) item.status = status;
  writeJson(KEYS.approvalQueue, list);
  toast(`Upload marked ${status}.`);
  window.renderAdminPowerSuite('content-commerce');
};

window.asSnapshotMaterialsNow = function () {
  const mats = getAllMaterials();
  const versions = readJson(KEYS.materialVersions, []);
  versions.unshift({
    id: `MV-${Date.now()}`,
    label: `Snapshot v${versions.length + 1}`,
    count: mats.length,
    ts: new Date().toISOString(),
    items: mats.slice(0, 200)
  });
  writeJson(KEYS.materialVersions, versions.slice(0, 15));
  toast(`Saved material snapshot (${mats.length} items).`);
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asExportMaterialSnapshot = function (id) {
  const v = readJson(KEYS.materialVersions, []).find((x) => x.id === id);
  if (!v) return;
  downloadBlob(`${v.id}-materials.json`, JSON.stringify(v, null, 2), 'application/json');
};

window.asRollbackMaterialSnapshot = function (id) {
  const v = readJson(KEYS.materialVersions, []).find((x) => x.id === id);
  if (!v || !Array.isArray(v.items)) return toast('Snapshot unavailable.');
  if (window.portalState?.adminData) window.portalState.adminData.materials = v.items;
  if (window.portalState?.globalData) window.portalState.globalData.materials = v.items;
  toast(`Restored local preview to ${v.label} (${v.items.length} items).`);
};

window.asExportFeeAgingCsv = function () {
  const fees = getAllFees();
  const rows = [['Student', 'Batch', 'Amount', 'Status', 'Date', 'AgeDays']];
  fees.forEach((f) => rows.push([f.Name || f.name || f.UserID, f.Batch || f.batch, f.Balance || f.Amount || 0, f.Status || f.status, f.Date || f.date, daysBetween(f.Date || f.date) ?? '']));
  downloadBlob('fee-aging-report.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

window.asSaveLowStockRule = function () {
  const threshold = Math.max(1, Number(document.getElementById('as-lowstock-thresh')?.value || 10));
  writeJson(KEYS.lowStockRule, { threshold, autoAlert: true });
  toast(`Low-stock threshold saved (${threshold} copies).`);
  window.renderAdminPowerSuite('content-commerce');
};

window.asSaveCourierStatus = function () {
  const oid = (document.getElementById('as-courier-order-id')?.value || '').trim();
  const awb = (document.getElementById('as-courier-awb')?.value || '').trim();
  const status = document.getElementById('as-courier-status')?.value || 'Dispatched';
  if (!oid || !awb) return toast('Enter Order ID and AWB number.');
  const map = readJson(KEYS.courierTracking, {});
  map[oid] = { awb, status, updatedAt: new Date().toISOString() };
  writeJson(KEYS.courierTracking, map);
  toast(`Tracking synced for order #${oid}.`);
  window.renderAdminPowerSuite('content-commerce');
};

window.asAddRefundTicket = function () {
  const cfg = readJson(KEYS.refundSla, { slaHours: 48, tickets: [] });
  cfg.tickets.unshift({
    id: `RF-${Date.now()}`,
    student: `Refund #${cfg.tickets.length + 1}`,
    amount: 499,
    status: 'OPEN',
    createdAt: new Date().toISOString()
  });
  writeJson(KEYS.refundSla, cfg);
  toast('Refund SLA ticket logged.');
  window.renderAdminPowerSuite('content-commerce');
};

window.asResolveRefund = function (id) {
  const cfg = readJson(KEYS.refundSla, { slaHours: 48, tickets: [] });
  const t = cfg.tickets.find((x) => x.id === id);
  if (t) t.status = 'RESOLVED';
  writeJson(KEYS.refundSla, cfg);
  window.renderAdminPowerSuite('content-commerce');
};

window.asUpdateTicketMeta = function (tid, field, val) {
  const map = readJson(KEYS.ticketSla, {});
  map[tid] = { ...(map[tid] || { priority: 'Normal', owner: 'Unassigned', status: 'OPEN' }), [field]: val, updatedAt: new Date().toISOString() };
  writeJson(KEYS.ticketSla, map);
  toast(`Updated ticket ${tid}.`);
};

window.asAddCannedReply = function () {
  const title = (document.getElementById('as-canned-title')?.value || '').trim();
  const category = (document.getElementById('as-canned-cat')?.value || 'General').trim();
  const body = (document.getElementById('as-canned-body')?.value || '').trim();
  if (!title || !body) return toast('Enter template title and reply text.');
  const list = readJson(KEYS.cannedReplies, getDefaultCannedReplies());
  list.unshift({ id: `CR-${Date.now()}`, title, category, body });
  writeJson(KEYS.cannedReplies, list);
  toast(`Template "${title}" saved.`);
  window.renderAdminPowerSuite('support-gov');
};

window.asCopyCannedReply = function (id) {
  const c = readJson(KEYS.cannedReplies, getDefaultCannedReplies()).find((x) => x.id === id);
  if (!c) return;
  navigator.clipboard?.writeText(c.body).catch(() => {});
  toast(`Copied "${c.title}".`);
};

window.asDeleteCannedReply = function (id) {
  const list = readJson(KEYS.cannedReplies, getDefaultCannedReplies());
  const target = list.find((x) => x.id === id);
  if (target) window.pushToAdminTrashBin('Canned Reply', target.title, target);
  writeJson(KEYS.cannedReplies, list.filter((x) => x.id !== id));
  window.renderAdminPowerSuite('support-gov');
};

window.asSaveExecSnapshot = function () {
  const enabled = Boolean(document.getElementById('as-exec-enabled')?.checked);
  const recipient = (document.getElementById('as-exec-email')?.value || '').trim();
  const dayOfMonth = Number(document.getElementById('as-exec-day')?.value || 1);
  writeJson(KEYS.execSnapshotCfg, { enabled, recipient, dayOfMonth });
  toast('Monthly Executive Snapshot schedule saved.');
};

window.asDownloadExecSnapshot = function () {
  const users = getAllUsers();
  const history = getAllHistory();
  const payload = {
    generatedAt: new Date().toISOString(),
    totalUsers: users.length,
    totalAttempts: history.length,
    totalMaterials: getAllMaterials().length,
    totalLiveTests: getAllLiveTests().length,
    emailQuota: getEmailQuotaState()
  };
  downloadBlob(`executive-snapshot-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(payload, null, 2), 'application/json');
};

window.asRestoreTrashItem = function (id) {
  const bin = purgeExpiredTrash();
  const item = bin.find((x) => x.id === id);
  if (!item) return;
  if (item.type === 'Canned Reply' && item.data) {
    const list = readJson(KEYS.cannedReplies, getDefaultCannedReplies());
    list.unshift(item.data);
    writeJson(KEYS.cannedReplies, list);
  } else if (item.type === 'Maintenance' && item.data) {
    const list = readJson(KEYS.maintenanceWindows, []);
    list.unshift(item.data);
    writeJson(KEYS.maintenanceWindows, list);
  } else if (item.type === 'Alert Logs' && Array.isArray(item.data)) {
    writeJson(KEYS.alertLogs, item.data);
  }
  writeJson(KEYS.trashBin, bin.filter((x) => x.id !== id));
  toast(`Restored "${item.label}".`);
  window.renderAdminPowerSuite('support-gov');
};

window.asEmptyTrashBin = function () {
  writeJson(KEYS.trashBin, []);
  toast('Trash bin emptied.');
  window.renderAdminPowerSuite('support-gov');
};

window.asExportCompliancePack = function (format = 'json') {
  const pack = {
    exportedAt: new Date().toISOString(),
    exportedBy: window.portalState?.currentUser?.name || window.portalState?.currentUser?.userId || 'Admin',
    emailQuota: getEmailQuotaState(),
    alertLogs: readJson(KEYS.alertLogs, []),
    userOptOuts: readJson(KEYS.userOptOuts, {}),
    maintenanceWindows: readJson(KEYS.maintenanceWindows, []),
    approvalQueue: readJson(KEYS.approvalQueue, []),
    attendanceOverrides: readJson(KEYS.attendanceOverrides, []),
    lowStockRule: readJson(KEYS.lowStockRule, {}),
    courierTracking: readJson(KEYS.courierTracking, {}),
    refundSla: readJson(KEYS.refundSla, {}),
    ticketSla: readJson(KEYS.ticketSla, {}),
    trashBinCount: purgeExpiredTrash().length
  };
  if (format === 'csv') {
    const rows = [
      ['Metric', 'Value'],
      ['Exported At', pack.exportedAt],
      ['Emails Sent Today', pack.emailQuota.sent],
      ['Alert Log Entries', pack.alertLogs.length],
      ['User Opt-Outs', Object.keys(pack.userOptOuts).length],
      ['Maintenance Windows', pack.maintenanceWindows.length],
      ['Pending Approvals', pack.approvalQueue.filter((a) => a.status === 'PENDING').length],
      ['Attendance Overrides', pack.attendanceOverrides.length],
      ['Trash Items', pack.trashBinCount]
    ];
    downloadBlob(`rp-compliance-pack-${new Date().toISOString().slice(0, 10)}.csv`, rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
  } else {
    downloadBlob(`rp-compliance-pack-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(pack, null, 2), 'application/json');
  }
};

// ---------------------------------------------------------------------------
// #6 Global Student 360° Unified Drawer
// ---------------------------------------------------------------------------
window.openStudent360Drawer = function (query) {
  const q = String(query || '').trim().toLowerCase();
  const users = getAllUsers();
  const match = q
    ? users.find((u) => [u.UserID, u.userId, u.Email, u.email, u.Name, u.name, u.Mobile, u.mobile].some((v) => String(v || '').toLowerCase().includes(q)))
    : users[0];

  let drawer = document.getElementById('rp-student-360-drawer');
  if (!drawer) {
    drawer = document.createElement('div');
    drawer.id = 'rp-student-360-drawer';
    drawer.style.cssText = 'position:fixed; inset:0; z-index:9998; background:rgba(15,23,42,0.52); display:flex; justify-content:flex-end;';
    drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.style.display = 'none'; });
    document.body.appendChild(drawer);
  }

  if (!match) {
    drawer.innerHTML = `<div style="width:min(460px,100%); background:var(--surface); height:100%; padding:20px; overflow-y:auto;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:nowrap;"><h4 style="margin:0; flex:1 1 auto; min-width:0;">Student 360° Profile</h4><button type="button" class="btn btn-secondary btn-sm" style="flex-shrink:0; margin-left:auto;" onclick="document.getElementById('rp-student-360-drawer').style.display='none'">✕ Close</button></div>
      <p style="margin-top:16px; color:var(--text-muted); font-size:13px;">No matching student found for "${esc(query)}". Try entering a Name, ID, or Email.</p>
    </div>`;
    drawer.style.display = 'flex';
    return;
  }

  const uid = String(match.UserID || match.userId || match.Email || match.email || '').trim();
  const uidLow = uid.toLowerCase();
  const userTests = getAllHistory().filter((h) => String(h.userId || h.UserID || '').toLowerCase() === uidLow);
  const avgWpm = userTests.length ? (userTests.reduce((s, t) => s + Number(t.netSpeed ?? t.NetSpeed ?? t.wpm ?? 0), 0) / userTests.length).toFixed(1) : '0.0';
  const avgAcc = userTests.length ? (userTests.reduce((s, t) => s + Number(t.accuracyPercentage ?? t.AccuracyPercentage ?? 0), 0) / userTests.length).toFixed(1) : '0.0';
  const userFees = getAllFees().filter((f) => String(f.UserID || f.userId || f.Email || '').toLowerCase() === uidLow);
  const userOrders = getAllBookOrders().filter((o) => String(o.UserID || o.userId || o.Email || '').toLowerCase() === uidLow);
  const userTickets = getAllFeedback().filter((f) => String(f.UserID || f.userId || f.Email || '').toLowerCase() === uidLow);

  drawer.innerHTML = `<div style="width:min(500px,100%); background:var(--surface); height:100%; padding:20px; overflow-y:auto; box-shadow:-8px 0 32px rgba(0,0,0,0.2);">
    <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:nowrap; border-bottom:1px solid var(--border); padding-bottom:12px; margin-bottom:14px; position:sticky; top:0; background:var(--surface); z-index:10;">
      <div style="flex:1 1 auto; min-width:0;">
        <div style="font-size:11px; font-weight:800; color:var(--primary); text-transform:uppercase;">Student 360° Profile</div>
        <h4 style="margin:2px 0; font-size:18px; color:var(--secondary);">${esc(match.Name || match.name || uid)}</h4>
        <div style="font-size:12px; color:var(--text-muted); word-break:break-word;">${esc(uid)} · ${esc(match.Email || match.email || '')} · Batch: <strong>${esc(match.Batch || match.batch || 'RP-Trail')}</strong></div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" style="flex-shrink:0; margin-left:auto;" onclick="document.getElementById('rp-student-360-drawer').style.display='none'">✕ Close</button>
    </div>
    <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 92px), 1fr)); gap:8px; margin-bottom:14px;">
      <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Tests</div><div style="font-size:18px; font-weight:800;">${userTests.length}</div></div>
      <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Avg WPM</div><div style="font-size:18px; font-weight:800; color:var(--primary);">${avgWpm}</div></div>
      <div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid var(--border);"><div style="font-size:10.5px; color:var(--text-muted);">Avg Acc</div><div style="font-size:18px; font-weight:800; color:#059669;">${avgAcc}%</div></div>
    </div>
    <h5 style="margin:12px 0 6px; font-size:13px;">Recent Tests (${userTests.length})</h5>
    ${userTests.slice(0, 6).map((t) => `<div style="padding:6px 8px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:11.5px; margin-bottom:4px;"><strong>${esc(t.examName || t.ExamName || 'Test')}</strong> — ${Number(t.netSpeed ?? t.NetSpeed ?? 0).toFixed(1)} WPM · ${Number(t.accuracyPercentage ?? t.AccuracyPercentage ?? 0).toFixed(1)}%</div>`).join('') || '<div style="font-size:12px; color:var(--text-muted);">No tests recorded.</div>'}
    <h5 style="margin:12px 0 6px; font-size:13px;">Fees (${userFees.length}) · Book Orders (${userOrders.length}) · Tickets (${userTickets.length})</h5>
    <div style="font-size:12px; color:var(--text-muted);">All linked billing, order, and support records are consolidated under this student profile.</div>
  </div>`;
  drawer.style.display = 'flex';
};

// ---------------------------------------------------------------------------
// #5 Global Visual Command Palette (Ctrl+K / Cmd+K)
// ---------------------------------------------------------------------------
const PALETTE_COMMANDS = [
  { label: 'Power Suite: Students & Batches', action: () => { window.switchAdminTab?.('power-suite'); window.renderAdminPowerSuite('students'); } },
  { label: 'Power Suite: Content & Money', action: () => { window.switchAdminTab?.('power-suite'); window.renderAdminPowerSuite('content-money'); } },
  { label: 'Power Suite: Helpdesk & Safety', action: () => { window.switchAdminTab?.('power-suite'); window.renderAdminPowerSuite('helpdesk-safety'); } },
  { label: 'Admin: Content Uploaded', action: () => window.switchAdminTab?.('content') },
  { label: 'Admin: Live Scheduled Tests & Proctoring', action: () => window.switchAdminTab?.('livetests') },
  { label: 'Admin: Book Store (Coupons & Orders)', action: () => window.switchAdminTab?.('books') },
  { label: 'Admin: User & Tab Permissions', action: () => window.switchAdminTab?.('users') },
  { label: 'Admin: Batch & Member Fees', action: () => window.switchAdminTab?.('fees') },
  { label: 'Admin: Attendance & Streak', action: () => window.switchAdminTab?.('attendance-matrix') },
  { label: 'Admin: Scheduled Alerts, Email & Telegram', action: () => window.switchAdminTab?.('scheduled-alerts') },
  { label: 'Admin: Banner & Maintenance Studio', action: () => window.switchAdminTab?.('banner') },
  { label: 'Admin: Branch Ops & Bulk CSV Import', action: () => window.switchAdminTab?.('enterprise-ops') },
  { label: 'Admin: Security & Logs', action: () => window.switchAdminTab?.('logs') },
  { label: 'Action: Open Student 360° Drawer', action: () => window.openStudent360Drawer('') },
  { label: 'Action: Check Broken Media Links', action: () => { window.switchAdminTab?.('power-suite'); window.asJumpToSuiteTool('content-money', 'Broken Media Link Checker'); window.asRunMediaLinkScan?.(true); } },
  { label: 'Action: Export Power Suite Summary (JSON)', action: () => window.asExportCompliancePack('json') },
  { label: 'Action: Export Power Suite Summary (CSV)', action: () => window.asExportCompliancePack('csv') },
  { label: 'Action: Refresh Admin Data', action: () => window.loadAdminData?.(true, { forceFresh: true }) }
];

window.openAdminCommandPalette = function () {
  const role = getCurrentRole();
  if (!['admin', 'superadmin'].includes(role)) return;
  let modal = document.getElementById('rp-admin-cmd-palette');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'rp-admin-cmd-palette';
    modal.style.cssText = 'position:fixed; inset:0; z-index:9999; background:rgba(15,23,42,0.55); display:flex; align-items:flex-start; justify-content:center; padding-top:12vh;';
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.style.display = 'none'; });
    document.body.appendChild(modal);
  }
  modal.innerHTML = `<div style="width:min(540px, 94vw); background:var(--surface); border:1px solid var(--border); border-radius:14px; overflow:hidden; box-shadow:0 24px 48px rgba(0,0,0,0.28);">
    <div style="display:flex; align-items:center; gap:8px; padding:12px 14px; border-bottom:1px solid var(--border);">
      <i class="fa-solid fa-magnifying-glass" style="color:var(--primary);"></i>
      <input type="text" id="rp-cmd-palette-input" placeholder="Jump to any admin tool, subtab, or action..." style="flex:1; border:none; outline:none; background:transparent; color:var(--secondary); font-size:14px;">
      <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="document.getElementById('rp-admin-cmd-palette').style.display='none'">Esc</button>
    </div>
    <div id="rp-cmd-palette-list" style="max-height:320px; overflow-y:auto; padding:8px;"></div>
  </div>`;
  modal.style.display = 'flex';
  const inp = document.getElementById('rp-cmd-palette-input');
  const listEl = document.getElementById('rp-cmd-palette-list');

  const renderList = (term) => {
    const t = String(term || '').trim().toLowerCase();
    const matches = PALETTE_COMMANDS.filter((c) => !t || c.label.toLowerCase().includes(t));
    listEl.innerHTML = matches.map((c, idx) => `
      <button type="button" data-cmd-idx="${PALETTE_COMMANDS.indexOf(c)}" style="width:100%; text-align:left; padding:9px 11px; border:none; background:${idx === 0 ? 'rgba(37,99,235,0.1)' : 'transparent'}; color:var(--secondary); border-radius:8px; cursor:pointer; font-size:13px; font-weight:700; display:block;">
        ${esc(c.label)}
      </button>
    `).join('') || `<div style="padding:14px; font-size:12px; color:var(--text-muted); text-align:center;">No matching commands.</div>`;
    listEl.querySelectorAll('button[data-cmd-idx]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.getAttribute('data-cmd-idx'));
        modal.style.display = 'none';
        if (window.portalState?.activeTab !== 'admin' && typeof window.navigateTo === 'function') window.navigateTo('admin');
        PALETTE_COMMANDS[i]?.action();
      };
    });
  };
  renderList('');
  inp?.focus();
  inp?.addEventListener('input', () => renderList(inp.value));
};

// ===========================================================================
// BATCH, MEDIA & GROWTH SUITE — 9 NEW ADMIN TOOLS (#1, #2, #4–#10)
// (Strictly excludes #3 Certificate Designer, #11 KPI Layout, #12 Webhooks)
// ===========================================================================

function getAllBatchesForSuite() {
  const users = getAllUsers();
  const fromUsers = users.map((u) => String(u.Batch || u.batch || '').trim()).filter(Boolean);
  const inst = typeof window.getInstituteBatchesList === 'function' ? (window.getInstituteBatchesList() || []) : [];
  return Array.from(new Set(['RP-Trail', ...inst, ...fromUsers])).sort();
}

function getAllAdminLogsForHeatmap() {
  const adm = getAdminData();
  const raw = []
    .concat(Array.isArray(adm.logs) ? adm.logs : [])
    .concat(Array.isArray(adm.securityLogs) ? adm.securityLogs : [])
    .concat(Array.isArray(window.portalState?.auditLogs) ? window.portalState.auditLogs : [])
    .concat(readJson(KEYS.alertLogs, []).map((l) => ({ Timestamp: l.ts, Action: `ALERT_${l.channel}`, User: l.recipient })))
    .concat(getAllFeedback().map((f) => ({ Timestamp: f.Date || f.date || f.Timestamp, Action: 'FEEDBACK', User: f.Name || f.name || 'User' })));
  return raw;
}

function getCurrentBrowserSummary() {
  const ua = String(navigator.userAgent || '');
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = 'Safari';
  let os = 'Desktop';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';
  return `${browser} on ${os}`;
}

function getOrEnsureSessionId() {
  let sid = '';
  try { sid = sessionStorage.getItem('rp_admin_sid_v1') || ''; } catch {}
  if (!sid) {
    sid = `SES-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    try { sessionStorage.setItem('rp_admin_sid_v1', sid); } catch {}
  }
  return sid;
}

function recordCurrentAdminSession() {
  const role = getCurrentRole();
  if (!['admin', 'superadmin'].includes(role)) return [];
  const sid = getOrEnsureSessionId();
  const user = window.portalState?.currentUser || {};
  const list = readJson(KEYS.adminSessions, []);
  const existing = list.find((s) => s.id === sid);
  const nowIso = new Date().toISOString();
  if (existing) {
    existing.lastActiveAt = nowIso;
  } else {
    list.unshift({
      id: sid,
      user: String(user.name || user.email || user.userId || 'Admin'),
      email: String(user.email || ''),
      role: role.toUpperCase(),
      device: getCurrentBrowserSummary(),
      screen: `${window.screen?.width || 0}×${window.screen?.height || 0}`,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local',
      startedAt: nowIso,
      lastActiveAt: nowIso,
      revoked: false
    });
  }
  const trimmed = list.slice(0, 25);
  writeJson(KEYS.adminSessions, trimmed);
  return trimmed;
}

let csvDryRunState = null;
let mediaAuditFilter = 'ALL';
let mediaScanRunning = false;

function buildGrowthOpsSection() {
  const users = getAllUsers();
  const batches = getAllBatchesForSuite();
  const transfers = readJson(KEYS.batchTransfers, []);
  const customCoupons = readJson(KEYS.couponTracker, []);
  const waitlistState = readJson(KEYS.seatWaitlist, { caps: {}, entries: [] });
  const importLogs = readJson(KEYS.csvImportLog, []);
  const sessions = recordCurrentAdminSession();
  const abList = readJson(KEYS.abBanners, []);
  const mediaAudit = readJson(KEYS.mediaLinkAudit, { scannedAt: '', items: [] });

  // #2 Coupon & Promo ROI Analytics (combine real coupons + fees/book orders)
  const adm = getAdminData();
  const realCoupons = []
    .concat(Array.isArray(adm.bookCoupons) ? adm.bookCoupons : [])
    .concat(Array.isArray(adm.coupons) ? adm.coupons : []);
  const allFeesAndOrders = [].concat(getAllFees()).concat(getAllBookOrders());
  const couponMap = new Map();
  realCoupons.forEach((c) => {
    const code = String(c.Code || c.code || '').trim().toUpperCase();
    if (!code) return;
    couponMap.set(code, {
      code,
      label: c.Note || c.note || c.Title || 'Store/Fee Coupon',
      uses: Number(c.UsedCount || c.usedCount || c.Uses || 0),
      discount: Number(c.TotalDiscount || c.totalDiscount || 0),
      revenue: Number(c.TotalRevenue || c.totalRevenue || 0),
      pct: Number(c.Percent || c.DiscountPercent || c.discountPercent || c.Value || 0)
    });
  });
  customCoupons.forEach((c) => {
    const code = String(c.code || '').trim().toUpperCase();
    if (!code) return;
    const prev = couponMap.get(code) || { code, label: c.label || 'Promo Campaign', uses: 0, discount: 0, revenue: 0, pct: 0 };
    couponMap.set(code, {
      ...prev,
      label: c.label || prev.label,
      uses: prev.uses + Number(c.uses || 0),
      discount: prev.discount + Number(c.discount || 0),
      revenue: prev.revenue + Number(c.revenue || 0)
    });
  });
  allFeesAndOrders.forEach((row) => {
    const code = String(row.CouponCode || row.couponCode || row.Coupon || row.coupon || '').trim().toUpperCase();
    if (!code) return;
    const prev = couponMap.get(code) || { code, label: 'Auto-detected from Ledger', uses: 0, discount: 0, revenue: 0, pct: 0 };
    prev.uses += 1;
    prev.discount += Number(row.Discount || row.discount || 0);
    prev.revenue += Number(row.Amount || row.amount || row.Total || row.total || 0);
    couponMap.set(code, prev);
  });
  const couponRows = Array.from(couponMap.values()).sort((a, b) => b.revenue - a.revenue);

  // #4 Staff Shift & Activity Heatmap (7 days x 6 4-hour blocks)
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const slotNames = ['00–04', '04–08', '08–12', '12–16', '16–20', '20–24'];
  const heat = Array.from({ length: 7 }, () => Array(6).fill(0));
  const actorCounts = new Map();
  let heatTotal = 0;
  getAllAdminLogsForHeatmap().forEach((lg) => {
    const rawTs = lg.Timestamp || lg.timestamp || lg.Date || lg.date || lg.ts || lg.createdAt;
    const dt = new Date(rawTs);
    if (Number.isNaN(dt.getTime())) return;
    const d = dt.getDay();
    const s = Math.floor(dt.getHours() / 4);
    heat[d][s]++;
    heatTotal++;
    const actor = String(lg.User || lg.user || lg.Admin || lg.admin || lg.Email || '').trim();
    if (actor) actorCounts.set(actor, (actorCounts.get(actor) || 0) + 1);
  });
  const maxHeat = Math.max(1, ...heat.flat());
  let peakDay = 0, peakSlot = 0;
  for (let d = 0; d < 7; d++) {
    for (let s = 0; s < 6; s++) {
      if (heat[d][s] > heat[peakDay][peakSlot]) { peakDay = d; peakSlot = s; }
    }
  }
  const topActor = Array.from(actorCounts.entries()).sort((a, b) => b[1] - a[1])[0];

  // #5 Automated Seat-Cap Waitlist counts per batch
  const enrolledCountByBatch = new Map();
  users.forEach((u) => {
    const bs = String(u.Batch || u.batch || 'RP-Trail').split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
    bs.forEach((b) => enrolledCountByBatch.set(b, (enrolledCountByBatch.get(b) || 0) + 1));
  });
  const wlEntries = Array.isArray(waitlistState.entries) ? waitlistState.entries : [];

  // #7 Exam Calendar Conflict Detector
  const liveTests = getAllLiveTests();
  const conflicts = [];
  for (let i = 0; i < liveTests.length; i++) {
    const a = liveTests[i];
    const sa = new Date(a.startTime).getTime();
    const ea = new Date(a.endTime).getTime();
    if (Number.isNaN(sa) || Number.isNaN(ea) || ea <= sa) continue;
    const ba = String(a.targetBatch || 'ALL').toLowerCase().split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
    for (let j = i + 1; j < liveTests.length; j++) {
      const b = liveTests[j];
      const sb = new Date(b.startTime).getTime();
      const eb = new Date(b.endTime).getTime();
      if (Number.isNaN(sb) || Number.isNaN(eb) || eb <= sb) continue;
      if (sa < eb && sb < ea) {
        const bb = String(b.targetBatch || 'ALL').toLowerCase().split(/[,;|]/).map((x) => x.trim()).filter(Boolean);
        const batchOverlap = ba.includes('all') || bb.includes('all') || ba.some((x) => bb.includes(x));
        if (batchOverlap) {
          const overlapMins = Math.round((Math.min(ea, eb) - Math.max(sa, sb)) / 60000);
          conflicts.push({
            aTitle: a.title || a.id || 'Test A',
            bTitle: b.title || b.id || 'Test B',
            batch: ba.includes('all') || bb.includes('all') ? 'ALL (Shared)' : ba.filter((x) => bb.includes(x)).join(', '),
            overlapMins
          });
        }
      }
    }
  }

  // #10 Media Link Checker filtered rows
  const auditItems = Array.isArray(mediaAudit.items) ? mediaAudit.items : [];
  const filteredAudit = mediaAuditFilter === 'ALL'
    ? auditItems
    : auditItems.filter((x) => x.status === mediaAuditFilter);
  const brokenCnt = auditItems.filter((x) => x.status === 'BROKEN').length;
  const warnCnt = auditItems.filter((x) => x.status === 'WARN').length;
  const okCnt = auditItems.filter((x) => x.status === 'OK').length;

  const activeSid = getOrEnsureSessionId();

  return `
    <!-- #1 Batch Transfer & Upgrade Wizard -->
    <div style="${cardStyle()} border-top:3px solid var(--primary);">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-right-left" style="color:var(--primary);"></i> 1. Batch Transfer &amp; Upgrade Wizard</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Move students between batches with instant pro-rata credit, net payable math, and transfer audit log.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportTransfersCsv()" ${transfers.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> Export Log</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-tr-student" class="form-control" list="as-users-datalist" placeholder="Student ID / Email" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <datalist id="as-tr-batches-list">${batches.map((b) => `<option value="${esc(b)}"></option>`).join('')}</datalist>
        <input type="text" id="as-tr-from" class="form-control" list="as-tr-batches-list" placeholder="From Batch" style="margin:0; min-height:34px; font-size:12px;">
        <input type="text" id="as-tr-to" class="form-control" list="as-tr-batches-list" placeholder="To Batch" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-old-fee" class="form-control" placeholder="Old Fee (₹)" value="1200" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-new-fee" class="form-control" placeholder="New Fee (₹)" value="2000" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-rem-days" class="form-control" placeholder="Remaining Days" value="45" min="0" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
        <input type="number" id="as-tr-tot-days" class="form-control" placeholder="Old Plan Days" value="90" min="1" oninput="window.asCalcTransferProRata()" style="margin:0; min-height:34px; font-size:12px;">
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:10px;">
        <span id="as-tr-preview">Pro-rata credit: <strong>₹600</strong> · Net payable for upgrade: <strong style="color:var(--primary);">₹1,400</strong></span>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asExecuteBatchTransfer()"><i class="fa-solid fa-check"></i> Record Transfer</button>
      </div>
      ${transfers.length ? `<div style="max-height:150px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">
        ${transfers.slice(0, 8).map((t) => `<div style="font-size:11.5px; padding:6px 9px; border-radius:7px; background:var(--background); border:1px solid var(--border); display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <span><strong>${esc(t.student)}</strong>: ${esc(t.fromBatch)} → <strong>${esc(t.toBatch)}</strong></span>
          <span>Credit ₹${Number(t.credit || 0).toLocaleString('en-IN')} · ${t.netDelta >= 0 ? `Due ₹${t.netDelta}` : `Refund ₹${Math.abs(t.netDelta)}`} · <small style="color:var(--text-muted);">${fmtDate(t.ts)}</small></span>
        </div>`).join('')}
      </div>` : ''}
    </div>

    <!-- #2 Coupon & Promo ROI Analytics -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-tags" style="color:#059669;"></i> 2. Coupon &amp; Promo ROI Analytics</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Side-by-side redemptions, gross revenue, discount given, and net ROI per promo code.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportCouponRoiCsv()" ${couponRows.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> Export CSV</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(120px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-cpn-code" class="form-control" placeholder="Code (e.g. SAVE20)" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-cpn-label" class="form-control" placeholder="Campaign Name" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-uses" class="form-control" placeholder="Redemptions" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-disc" class="form-control" placeholder="Discount (₹)" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-cpn-rev" class="form-control" placeholder="Gross Rev (₹)" min="0" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddTrackedCoupon()">Add / Log</button>
      </div>
      ${couponRows.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No coupon activity recorded yet. Log a campaign above or wait for orders using promo codes.</div>` : `
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <thead><tr style="border-bottom:1px solid var(--border); text-align:left;">
              <th style="padding:6px;">Code</th><th style="padding:6px;">Campaign</th><th style="padding:6px; text-align:right;">Uses</th><th style="padding:6px; text-align:right;">Discount</th><th style="padding:6px; text-align:right;">Revenue</th><th style="padding:6px; text-align:right;">ROI</th>
            </tr></thead>
            <tbody>
              ${couponRows.map((c) => {
                const net = c.revenue - c.discount;
                const roi = c.discount > 0 ? `${(net / c.discount).toFixed(2)}x` : (c.revenue > 0 ? '∞' : '—');
                return `<tr style="border-bottom:1px solid var(--border);">
                  <td style="padding:6px; font-weight:800; color:var(--primary);">${esc(c.code)}</td>
                  <td style="padding:6px;">${esc(c.label)}</td>
                  <td style="padding:6px; text-align:right;">${c.uses}</td>
                  <td style="padding:6px; text-align:right; color:#d97706;">₹${c.discount.toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; font-weight:700; color:#059669;">₹${c.revenue.toLocaleString('en-IN')}</td>
                  <td style="padding:6px; text-align:right; font-weight:800;">${roi}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>

    <!-- #4 Staff Shift & Activity Heatmap -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-fire" style="color:#ea580c;"></i> 4. Staff Shift &amp; Activity Heatmap</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${heatTotal} actions indexed · Peak: <strong>${dayNames[peakDay]} ${slotNames[peakSlot]}h</strong>${topActor ? ` · Most active: <strong>${esc(topActor[0])}</strong> (${topActor[1]})` : ''}</div>
        </div>
      </div>
      <div style="overflow-x:auto;">
        <table style="width:100%; border-collapse:separate; border-spacing:4px; font-size:11px;">
          <thead><tr><th style="text-align:left; width:44px;">Day</th>${slotNames.map((s) => `<th style="text-align:center; color:var(--text-muted);">${s}h</th>`).join('')}</tr></thead>
          <tbody>
            ${dayNames.map((dn, d) => `<tr>
              <td style="font-weight:700; color:var(--secondary);">${dn}</td>
              ${slotNames.map((_, s) => {
                const cnt = heat[d][s];
                const alpha = cnt === 0 ? 0.06 : Math.min(0.95, 0.2 + (cnt / maxHeat) * 0.75);
                const txtColor = cnt > maxHeat * 0.55 ? '#fff' : 'var(--secondary)';
                return `<td title="${dn} ${slotNames[s]}h: ${cnt} events" style="text-align:center; padding:8px 4px; border-radius:6px; font-weight:800; background:rgba(37,99,235,${alpha.toFixed(2)}); color:${txtColor};">${cnt || '·'}</td>`;
              }).join('')}
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <!-- #5 Automated Seat-Cap Waitlist -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-list-ol" style="color:#7c3aed;"></i> 5. Automated Seat-Cap Waitlist</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Set max seats per batch and promote the oldest waitlisted student in one click when a seat opens.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-wl-cap-batch" class="form-control" list="as-tr-batches-list" placeholder="Batch name" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-wl-cap-max" class="form-control" placeholder="Seat Cap" min="1" value="60" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSaveBatchSeatCap()">Save Cap</button>
        <input type="text" id="as-wl-stu-name" class="form-control" placeholder="Student Name/Email" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddWaitlistStudent()">Add to Waitlist</button>
      </div>
      ${Object.keys(waitlistState.caps || {}).length ? `<div style="display:flex; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        ${Object.entries(waitlistState.caps).map(([b, cap]) => {
          const cur = enrolledCountByBatch.get(b) || 0;
          const full = cur >= Number(cap);
          return `<div style="padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid ${full ? '#dc2626' : 'var(--border)'}; font-size:11.5px;">
            <strong>${esc(b)}</strong>: ${cur}/${cap} seats ${full ? '<strong style="color:#dc2626;">FULL</strong>' : `<span style="color:#059669;">(${Number(cap) - cur} open)</span>`}
            <button type="button" class="btn btn-secondary btn-sm" style="margin-left:6px; padding:1px 7px; font-size:10.5px;" onclick="window.asPromoteNextWaitlist('${esc(b)}')">Promote Next</button>
          </div>`;
        }).join('')}
      </div>` : ''}
      ${wlEntries.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Waitlist queue is empty.</div>` : wlEntries.slice(0, 15).map((e) => `
        <div style="display:flex; justify-content:space-between; align-items:center; padding:6px 10px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
          <span><strong>${esc(e.student)}</strong> · Batch: ${esc(e.batch)} · <strong style="color:${e.status === 'PROMOTED' ? '#059669' : '#d97706'};">${esc(e.status)}</strong></span>
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asRemoveWaitlistEntry('${esc(e.id)}')">Remove</button>
        </div>
      `).join('')}
    </div>

    <!-- #6 Bulk CSV Student Importer with Dry-Run Validation -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-file-import" style="color:#0284c7;"></i> 6. Bulk CSV Student Importer (Dry-Run Validator)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Header: <code>Name,Email,Mobile,Batch,Role</code>. Checks duplicates, bad emails, and missing fields before importing.</div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <input type="file" id="as-csv-file" accept=".csv,.txt" style="font-size:11px; max-width:175px;" onchange="window.asLoadCsvImportFile(this)">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asDownloadSampleStudentCsv()">Sample CSV</button>
        </div>
      </div>
      <textarea id="as-csv-paste" class="form-control" rows="3" placeholder="Name,Email,Mobile,Batch,Role&#10;Asha Verma,asha@example.com,9876543210,RP-Trail,user" style="font-size:11.5px; font-family:monospace; margin-bottom:8px;"></textarea>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunCsvDryRun()"><i class="fa-solid fa-vial"></i> Run Dry-Run Validation</button>
        <button type="button" id="as-csv-commit-btn" class="btn btn-success btn-sm" onclick="window.asCommitValidCsvRows()" ${csvDryRunState && csvDryRunState.valid.length ? '' : 'disabled'}><i class="fa-solid fa-upload"></i> Import Valid Rows (${csvDryRunState ? csvDryRunState.valid.length : 0})</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asDownloadCsvErrors()" ${csvDryRunState && csvDryRunState.errors.length ? '' : 'disabled'}>Export Errors</button>
      </div>
      <div id="as-csv-preview-box">${csvDryRunState ? renderCsvDryRunPreviewHtml(csvDryRunState) : ''}</div>
      ${importLogs.length ? `<div style="margin-top:8px; font-size:11px; color:var(--text-muted);">Last import: ${fmtDate(importLogs[0].ts)} (${importLogs[0].imported} students added).</div>` : ''}
    </div>

    <!-- #7 Exam Calendar Conflict Detector -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-calendar-xmark" style="color:${conflicts.length ? '#dc2626' : '#059669'};"></i> 7. Exam Calendar Conflict Detector</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Scanned ${liveTests.length} live tests · <strong>${conflicts.length}</strong> overlap${conflicts.length === 1 ? '' : 's'} detected.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-cf-batch" class="form-control" list="as-tr-batches-list" value="ALL" placeholder="Target Batch" style="margin:0; min-height:32px; font-size:12px;">
        <input type="datetime-local" id="as-cf-start" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
        <input type="datetime-local" id="as-cf-end" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asCheckProposedSlot()">Test Proposed Slot</button>
      </div>
      <div id="as-cf-slot-result" style="font-size:12px; margin-bottom:8px;"></div>
      ${conflicts.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">Zero overlapping Live Tests found across all batches.</div>` : conflicts.map((c) => `
        <div style="padding:7px 10px; border-radius:8px; background:rgba(220,38,38,0.08); border:1px solid rgba(220,38,38,0.28); font-size:12px; margin-bottom:5px;">
          <strong style="color:#dc2626;">CONFLICT (${c.overlapMins} min overlap)</strong> · Batch: ${esc(c.batch)} — <strong>${esc(c.aTitle)}</strong> overlaps <strong>${esc(c.bTitle)}</strong>
        </div>
      `).join('')}
    </div>

    <!-- #8 Session & Device Security Console -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-laptop-code" style="color:#4f46e5;"></i> 8. Session &amp; Device Security Console</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Inspect tracked admin browser sessions on this workspace and revoke stale entries.</div>
        </div>
        <button type="button" class="btn btn-danger btn-sm" onclick="window.asRevokeOtherSessions()"><i class="fa-solid fa-ban"></i> Revoke Other Sessions</button>
      </div>
      <div style="display:flex; flex-direction:column; gap:6px;">
        ${sessions.map((s) => `
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:8px 10px; border-radius:8px; background:${s.revoked ? 'rgba(220,38,38,0.05)' : 'var(--background)'}; border:1px solid var(--border); font-size:12px;">
            <div>
              <strong>${esc(s.device)}</strong> ${s.id === activeSid ? `<span style="color:#059669; font-weight:800;">(Current)</span>` : ''}
              <div style="font-size:11px; color:var(--text-muted);">${esc(s.user)} (${esc(s.role)}) · ${esc(s.screen)} · ${esc(s.tz)} · Last active ${fmtDate(s.lastActiveAt)}</div>
            </div>
            ${s.revoked ? `<span style="color:#dc2626; font-weight:800;">REVOKED</span>` : (s.id === activeSid ? `<span style="color:#059669; font-weight:800;">ACTIVE</span>` : `<button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:11px;" onclick="window.asRevokeSingleSession('${esc(s.id)}')">Revoke</button>`)}
          </div>
        `).join('')}
      </div>
      <div style="margin-top:6px; font-size:10.5px; color:var(--text-muted);">Note: Revocation invalidates tracked session records locally in this browser console; server-side cookie rotation still depends on your Apps Script backend.</div>
    </div>

    <!-- #9 Announcement A/B Performance Tracker -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-flask-vial" style="color:#0d9488;"></i> 9. Announcement A/B Performance Tracker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Compare banner Variant A vs Variant B impressions, clicks, CTR%, and winning lift.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-ab-name" class="form-control" placeholder="Experiment Name" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-ab-a" class="form-control" placeholder="Variant A Headline" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-ab-b" class="form-control" placeholder="Variant B Headline" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asCreateAbTest()">Create A/B Test</button>
      </div>
      ${abList.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No banner A/B experiments created yet.</div>` : abList.map((ab) => {
        const ctrA = ab.impA > 0 ? (ab.clkA / ab.impA) * 100 : 0;
        const ctrB = ab.impB > 0 ? (ab.clkB / ab.impB) * 100 : 0;
        const winner = (ab.impA + ab.impB) < 2 ? 'Collecting' : (ctrA === ctrB ? 'Tie' : (ctrA > ctrB ? 'Variant A Leading' : 'Variant B Leading'));
        const lift = ctrA > 0 && ctrB > 0 ? `${Math.abs(((Math.max(ctrA, ctrB) - Math.min(ctrA, ctrB)) / Math.min(ctrA, ctrB)) * 100).toFixed(1)}% lift` : '';
        return `<div style="padding:9px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:6px;">
          <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
            <strong>${esc(ab.name)}</strong>
            <span style="font-weight:800; color:#059669;">${esc(winner)}${lift ? ` (${lift})` : ''}</span>
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(190px, 1fr)); gap:8px;">
            <div style="padding:6px 8px; border-radius:7px; border:1px solid var(--border); background:var(--surface);">
              <strong>A:</strong> ${esc(ab.titleA)} — <strong>${ctrA.toFixed(1)}% CTR</strong> (${ab.clkA}/${ab.impA})
              <div style="display:flex; gap:4px; margin-top:4px;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.asRecordAbStat('${esc(ab.id)}','A','imp')">+1 View</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.asRecordAbStat('${esc(ab.id)}','A','clk')">+1 Click</button>
              </div>
            </div>
            <div style="padding:6px 8px; border-radius:7px; border:1px solid var(--border); background:var(--surface);">
              <strong>B:</strong> ${esc(ab.titleB)} — <strong>${ctrB.toFixed(1)}% CTR</strong> (${ab.clkB}/${ab.impB})
              <div style="display:flex; gap:4px; margin-top:4px;">
                <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.asRecordAbStat('${esc(ab.id)}','B','imp')">+1 View</button>
                <button type="button" class="btn btn-secondary btn-sm" style="padding:1px 6px; font-size:10px;" onclick="window.asRecordAbStat('${esc(ab.id)}','B','clk')">+1 Click</button>
              </div>
            </div>
          </div>
        </div>`;
      }).join('')}
    </div>

    <!-- #10 Automated Broken-Media Link Checker -->
    <div style="${cardStyle()} border-top:3px solid #dc2626;">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-link-slash" style="color:#dc2626;"></i> 10. Automated Broken-Media Link Checker</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">
            ${mediaAudit.scannedAt ? `Last scan ${fmtDate(mediaAudit.scannedAt)} · ` : ''}${auditItems.length} links (${okCnt} OK · ${warnCnt} Warn · <strong style="color:${brokenCnt ? '#dc2626' : '#059669'};">${brokenCnt} Broken</strong>)
          </div>
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap;">
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunMediaLinkScan(false)" ${mediaScanRunning ? 'disabled' : ''}><i class="fa-solid fa-stethoscope"></i> Syntax Audit</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asRunMediaLinkScan(true)" ${mediaScanRunning ? 'disabled' : ''}><i class="fa-solid fa-satellite-dish"></i> Live Probe (Top 40)</button>
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asExportMediaAuditCsv()" ${auditItems.length ? '' : 'disabled'}><i class="fa-solid fa-file-csv"></i> CSV</button>
        </div>
      </div>
      <div style="display:flex; gap:5px; flex-wrap:wrap; margin-bottom:8px;">
        ${['ALL', 'BROKEN', 'WARN', 'OK'].map((st) => `<button type="button" class="btn btn-sm ${mediaAuditFilter === st ? 'btn-primary' : 'btn-secondary'}" style="padding:2px 8px; font-size:11px;" onclick="window.asFilterMediaAudit('${st}')">${st}</button>`).join('')}
      </div>
      ${filteredAudit.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Run a Syntax Audit or Live Probe to inspect Drive, audio, video, and PDF URLs across uploaded materials.</div>` : `
        <div style="max-height:220px; overflow-y:auto; display:flex; flex-direction:column; gap:4px;">
          ${filteredAudit.slice(0, 50).map((it) => {
            const col = it.status === 'BROKEN' ? '#dc2626' : (it.status === 'WARN' ? '#d97706' : '#059669');
            return `<div style="padding:6px 9px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:11.5px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <div style="min-width:0; flex:1;"><strong>${esc(it.title)}</strong> <small style="color:var(--text-muted);">[${esc(it.field)}]</small><div style="color:var(--text-muted); font-size:10.5px; word-break:break-all;">${esc(it.url)}</div></div>
              <span style="font-weight:800; color:${col}; white-space:nowrap;">${esc(it.status)} · ${esc(it.note)}</span>
            </div>`;
          }).join('')}
        </div>
      `}
      <div style="margin-top:6px; font-size:10.5px; color:var(--text-muted);">Note: Live Probe uses browser <code>no-cors</code> requests for cross-origin URLs (Drive/YouTube), so reachable links report opaque <code>OK/WARN</code> rather than HTTP 404 bodies blocked by CORS.</div>
    </div>
  `;
}

function renderCsvDryRunPreviewHtml(state) {
  return `<div style="padding:9px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px;">
    <div style="margin-bottom:6px;">Dry-run complete: <strong style="color:#059669;">${state.valid.length} valid</strong> · <strong style="color:${state.errors.length ? '#dc2626' : 'var(--text-muted)'};">${state.errors.length} error(s)</strong></div>
    ${state.errors.length ? `<div style="max-height:110px; overflow-y:auto; color:#dc2626; font-size:11px;">${state.errors.map((e) => `<div>Row ${e.row}: ${esc(e.reason)} (${esc(e.raw)})</div>`).join('')}</div>` : '<div style="color:#059669; font-size:11px;">All rows passed validation and are ready to import.</div>'}
  </div>`;
}

// ---- Handlers for Growth & Ops Suite ----

window.asCalcTransferProRata = function () {
  const oldFee = Math.max(0, Number(document.getElementById('as-tr-old-fee')?.value || 0));
  const newFee = Math.max(0, Number(document.getElementById('as-tr-new-fee')?.value || 0));
  const rem = Math.max(0, Number(document.getElementById('as-tr-rem-days')?.value || 0));
  const tot = Math.max(1, Number(document.getElementById('as-tr-tot-days')?.value || 1));
  const credit = Math.round(oldFee * Math.min(1, rem / tot));
  const delta = newFee - credit;
  const el = document.getElementById('as-tr-preview');
  if (el) {
    el.innerHTML = `Pro-rata credit: <strong>₹${credit.toLocaleString('en-IN')}</strong> · ${delta >= 0
      ? `Net payable for upgrade: <strong style="color:var(--primary);">₹${delta.toLocaleString('en-IN')}</strong>`
      : `Net refund / surplus: <strong style="color:#059669;">₹${Math.abs(delta).toLocaleString('en-IN')}</strong>`}`;
  }
};

window.asExecuteBatchTransfer = function () {
  const student = (document.getElementById('as-tr-student')?.value || '').trim();
  const fromBatch = (document.getElementById('as-tr-from')?.value || '').trim() || 'RP-Trail';
  const toBatch = (document.getElementById('as-tr-to')?.value || '').trim();
  if (!student || !toBatch) return toast('Enter student and target batch.');
  const oldFee = Math.max(0, Number(document.getElementById('as-tr-old-fee')?.value || 0));
  const newFee = Math.max(0, Number(document.getElementById('as-tr-new-fee')?.value || 0));
  const rem = Math.max(0, Number(document.getElementById('as-tr-rem-days')?.value || 0));
  const tot = Math.max(1, Number(document.getElementById('as-tr-tot-days')?.value || 1));
  const credit = Math.round(oldFee * Math.min(1, rem / tot));
  const netDelta = newFee - credit;
  const u = getAllUsers().find((x) => [x.UserID, x.userId, x.Email, x.email].some((v) => String(v || '').toLowerCase() === student.toLowerCase()));
  if (u) { u.Batch = toBatch; u.batch = toBatch; }
  const list = readJson(KEYS.batchTransfers, []);
  list.unshift({ id: `TR-${Date.now()}`, student, fromBatch, toBatch, credit, netDelta, ts: new Date().toISOString() });
  writeJson(KEYS.batchTransfers, list.slice(0, 100));
  toast(`Recorded transfer for ${student} → ${toBatch}.`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asExportTransfersCsv = function () {
  const rows = [['Student', 'From', 'To', 'Credit', 'NetDelta', 'Timestamp']];
  readJson(KEYS.batchTransfers, []).forEach((t) => rows.push([t.student, t.fromBatch, t.toBatch, t.credit, t.netDelta, t.ts]));
  downloadBlob('batch-transfers.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

window.asAddTrackedCoupon = function () {
  const code = (document.getElementById('as-cpn-code')?.value || '').trim().toUpperCase();
  if (!code) return toast('Enter a coupon code.');
  const label = (document.getElementById('as-cpn-label')?.value || 'Campaign').trim();
  const uses = Math.max(0, Number(document.getElementById('as-cpn-uses')?.value || 0));
  const discount = Math.max(0, Number(document.getElementById('as-cpn-disc')?.value || 0));
  const revenue = Math.max(0, Number(document.getElementById('as-cpn-rev')?.value || 0));
  const list = readJson(KEYS.couponTracker, []);
  list.unshift({ code, label, uses, discount, revenue, ts: new Date().toISOString() });
  writeJson(KEYS.couponTracker, list);
  toast(`Logged coupon note for ${code}.`);
  window.renderAdminPowerSuite('content-money');
};

window.asExportCouponRoiCsv = function () {
  const rows = [['Code', 'Campaign', 'Uses', 'Discount', 'Revenue']];
  readJson(KEYS.couponTracker, []).forEach((c) => rows.push([c.code, c.label, c.uses, c.discount, c.revenue]));
  downloadBlob('coupon-roi.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

window.asSaveBatchSeatCap = function () {
  const b = (document.getElementById('as-wl-cap-batch')?.value || '').trim();
  const cap = Math.max(1, Number(document.getElementById('as-wl-cap-max')?.value || 60));
  if (!b) return toast('Enter batch name.');
  const st = readJson(KEYS.seatWaitlist, { caps: {}, entries: [] });
  st.caps[b] = cap;
  writeJson(KEYS.seatWaitlist, st);
  toast(`Seat cap for ${b} set to ${cap}.`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asAddWaitlistStudent = function () {
  const b = (document.getElementById('as-wl-cap-batch')?.value || 'RP-Trail').trim();
  const student = (document.getElementById('as-wl-stu-name')?.value || '').trim();
  if (!student) return toast('Enter student name or email.');
  const st = readJson(KEYS.seatWaitlist, { caps: {}, entries: [] });
  st.entries.push({ id: `WL-${Date.now()}`, batch: b, student, status: 'WAITING', ts: new Date().toISOString() });
  writeJson(KEYS.seatWaitlist, st);
  toast(`${student} added to ${b} waitlist.`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asPromoteNextWaitlist = function (batch) {
  const st = readJson(KEYS.seatWaitlist, { caps: {}, entries: [] });
  const next = st.entries.find((e) => e.batch === batch && e.status === 'WAITING');
  if (!next) return toast(`No waiting students in ${batch}.`);
  next.status = 'PROMOTED';
  writeJson(KEYS.seatWaitlist, st);
  recordAlertDeliveryLog({ channel: 'Email', recipient: next.student, subject: `Seat Opened in ${batch}`, status: 'sent' });
  toast(`Promoted ${next.student} for ${batch} (alert queued/logged).`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asRemoveWaitlistEntry = function (id) {
  const st = readJson(KEYS.seatWaitlist, { caps: {}, entries: [] });
  st.entries = st.entries.filter((e) => e.id !== id);
  writeJson(KEYS.seatWaitlist, st);
  window.renderAdminPowerSuite('growth-ops');
};

window.asLoadCsvImportFile = function (inp) {
  const file = inp?.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const area = document.getElementById('as-csv-paste');
    if (area) area.value = String(reader.result || '');
    toast(`Loaded ${file.name}. Click "Run Dry-Run Validation".`);
  };
  reader.readAsText(file);
};

window.asDownloadSampleStudentCsv = function () {
  const sample = 'Name,Email,Mobile,Batch,Role\nAsha Verma,asha@example.com,9876543210,RP-Trail,user\nRavi Kumar,ravi@example.com,9876501234,SSC-Steno,user\n';
  downloadBlob('sample-students.csv', sample, 'text/csv;charset=utf-8');
};

window.asRunCsvDryRun = function () {
  const raw = String(document.getElementById('as-csv-paste')?.value || '').trim();
  if (!raw) return toast('Paste CSV rows or select a CSV file first.');
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const startIdx = /^name\s*,/i.test(lines[0]) ? 1 : 0;
  const existingEmails = new Set(getAllUsers().map((u) => String(u.Email || u.email || '').trim().toLowerCase()).filter(Boolean));
  const seenInCsv = new Set();
  const valid = [];
  const errors = [];
  for (let i = startIdx; i < lines.length; i++) {
    const parts = lines[i].split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
    const [name, email, mobile, batch, role] = parts;
    const emLow = String(email || '').toLowerCase();
    const roleLow = String(role || 'user').toLowerCase();
    if (!name || !emLow) errors.push({ row: i + 1, reason: 'Missing Name or Email', raw: lines[i] });
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emLow)) errors.push({ row: i + 1, reason: 'Invalid email format', raw: lines[i] });
    else if (existingEmails.has(emLow) || seenInCsv.has(emLow)) errors.push({ row: i + 1, reason: 'Duplicate email', raw: lines[i] });
    else if (!['user', 'admin', 'monitor', 'student'].includes(roleLow)) errors.push({ row: i + 1, reason: `Invalid role "${roleLow}"`, raw: lines[i] });
    else {
      seenInCsv.add(emLow);
      valid.push({ Name: name, Email: emLow, Mobile: mobile || '', Batch: batch || 'RP-Trail', Role: roleLow === 'student' ? 'user' : roleLow });
    }
  }
  csvDryRunState = { valid, errors };
  toast(`Dry-run done: ${valid.length} valid, ${errors.length} error(s).`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asCommitValidCsvRows = function () {
  if (!csvDryRunState || !csvDryRunState.valid.length) return toast('No valid rows to import.');
  const adm = getAdminData();
  if (!Array.isArray(adm.users)) adm.users = [];
  csvDryRunState.valid.forEach((r) => adm.users.push({ ...r, UserID: `IMP-${Date.now()}-${Math.floor(Math.random() * 999)}` }));
  const count = csvDryRunState.valid.length;
  const logs = readJson(KEYS.csvImportLog, []);
  logs.unshift({ ts: new Date().toISOString(), imported: count });
  writeJson(KEYS.csvImportLog, logs.slice(0, 20));
  csvDryRunState = null;
  toast(`Imported ${count} validated student${count === 1 ? '' : 's'} into workspace.`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asDownloadCsvErrors = function () {
  if (!csvDryRunState || !csvDryRunState.errors.length) return;
  const rows = [['Row', 'Reason', 'RawData']];
  csvDryRunState.errors.forEach((e) => rows.push([e.row, e.reason, e.raw]));
  downloadBlob('csv-import-errors.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

window.asCheckProposedSlot = function () {
  const batch = (document.getElementById('as-cf-batch')?.value || 'ALL').trim().toLowerCase();
  const s = new Date(document.getElementById('as-cf-start')?.value || '').getTime();
  const e = new Date(document.getElementById('as-cf-end')?.value || '').getTime();
  const out = document.getElementById('as-cf-slot-result');
  if (Number.isNaN(s) || Number.isNaN(e) || e <= s) return toast('Select valid start and end times.');
  const hits = getAllLiveTests().filter((lt) => {
    const ls = new Date(lt.startTime).getTime();
    const le = new Date(lt.endTime).getTime();
    if (Number.isNaN(ls) || Number.isNaN(le) || !(s < le && ls < e)) return false;
    const tb = String(lt.targetBatch || 'ALL').toLowerCase();
    return batch === 'all' || tb.includes('all') || tb.includes(batch);
  });
  if (!out) return;
  out.innerHTML = hits.length === 0
    ? '<span style="color:#059669; font-weight:800;">✓ Clear! No conflicting Live Tests for that slot.</span>'
    : `<span style="color:#dc2626; font-weight:800;">⚠ Overlaps ${hits.length} test(s): ${hits.map((h) => esc(h.title || h.id)).join(', ')}</span>`;
};

window.asRevokeSingleSession = function (sid) {
  const list = readJson(KEYS.adminSessions, []);
  const s = list.find((x) => x.id === sid);
  if (s) s.revoked = true;
  writeJson(KEYS.adminSessions, list);
  toast(`Session ${sid} marked revoked.`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asRevokeOtherSessions = function () {
  const activeSid = getOrEnsureSessionId();
  const list = readJson(KEYS.adminSessions, []);
  let count = 0;
  list.forEach((s) => {
    if (s.id !== activeSid && !s.revoked) { s.revoked = true; count++; }
  });
  writeJson(KEYS.adminSessions, list);
  toast(`Revoked ${count} other tracked session(s).`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asCreateAbTest = function () {
  const name = (document.getElementById('as-ab-name')?.value || '').trim();
  const titleA = (document.getElementById('as-ab-a')?.value || '').trim();
  const titleB = (document.getElementById('as-ab-b')?.value || '').trim();
  if (!name || !titleA || !titleB) return toast('Fill experiment name and both headlines.');
  const list = readJson(KEYS.abBanners, []);
  list.unshift({ id: `AB-${Date.now()}`, name, titleA, titleB, impA: 0, clkA: 0, impB: 0, clkB: 0 });
  writeJson(KEYS.abBanners, list);
  toast(`Created A/B test "${name}".`);
  window.renderAdminPowerSuite('growth-ops');
};

window.asRecordAbStat = function (id, variant, metric) {
  const list = readJson(KEYS.abBanners, []);
  const ab = list.find((x) => x.id === id);
  if (!ab) return;
  const key = `${metric}${variant}`;
  ab[key] = Number(ab[key] || 0) + 1;
  if (metric === 'clk') {
    const impKey = `imp${variant}`;
    if (Number(ab[impKey] || 0) < ab[key]) ab[impKey] = ab[key];
  }
  writeJson(KEYS.abBanners, list);
  window.renderAdminPowerSuite('growth-ops');
};

window.asFilterMediaAudit = function (st) {
  mediaAuditFilter = st || 'ALL';
  window.renderAdminPowerSuite('content-money');
};

window.asRunMediaLinkScan = async function (liveProbe = false) {
  if (mediaScanRunning) return;
  mediaScanRunning = true;
  const mats = getAllMaterials();
  const urlFields = ['AudioUrl', 'audioUrl', 'PdfUrl', 'pdfUrl', 'VideoUrl', 'videoUrl', 'Url', 'url', 'Link', 'link', 'DriveUrl', 'driveUrl', 'FileUrl', 'fileUrl'];
  const items = [];
  mats.forEach((m) => {
    const title = String(m.Title || m.title || m.ID || m.id || 'Material').trim();
    urlFields.forEach((f) => {
      const val = String(m[f] || '').trim();
      if (!val) return;
      if (/^(placeholder|todo|n\/a|none|-|#)$/i.test(val)) {
        items.push({ title, field: f, url: val, status: 'BROKEN', note: 'Placeholder value' });
      } else if (!/^https?:\/\//i.test(val) && !val.startsWith('./') && !val.startsWith('/')) {
        items.push({ title, field: f, url: val, status: 'WARN', note: 'Missing http(s) scheme' });
      } else {
        items.push({ title, field: f, url: val, status: 'OK', note: 'Valid syntax' });
      }
    });
  });

  if (liveProbe) {
    toast(`Probing up to 40 media links...`);
    const probeTargets = items.filter((x) => /^https?:\/\//i.test(x.url)).slice(0, 40);
    await Promise.all(probeTargets.map(async (item) => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 5000);
      try {
        await fetch(item.url, { method: 'HEAD', mode: 'no-cors', signal: ctrl.signal });
        item.status = 'OK';
        item.note = 'Reachable (opaque/HEAD)';
      } catch {
        item.status = 'WARN';
        item.note = 'Timeout or blocked';
      } finally {
        clearTimeout(t);
      }
    }));
  }

  writeJson(KEYS.mediaLinkAudit, { scannedAt: new Date().toISOString(), items });
  mediaScanRunning = false;
  toast(`Media audit finished (${items.length} link${items.length === 1 ? '' : 's'} checked).`);
  window.renderAdminPowerSuite('content-money');
};

window.asExportMediaAuditCsv = function () {
  const data = readJson(KEYS.mediaLinkAudit, { items: [] });
  const rows = [['Material', 'Field', 'URL', 'Status', 'Note']];
  (data.items || []).forEach((it) => rows.push([it.title, it.field, it.url, it.status, it.note]));
  downloadBlob('media-link-audit.csv', rows.map((r) => r.map(csvCell).join(',')).join('\n'), 'text/csv;charset=utf-8');
};

// ===========================================================================
// AUTOMATION & GOVERNANCE+ SUITE — 11 NEW ADMIN TOOLS
// (#1, #2, #3, #4, #5, #7, #8, #9, #10, #11, #12 — excludes #6 Referral Tracker)
// ===========================================================================

function recordAuditDiff(entity, field, beforeVal, afterVal) {
  const list = readJson(KEYS.auditDiffs, []);
  const actor = String(window.portalState?.currentUser?.name || window.portalState?.currentUser?.email || 'Admin');
  list.unshift({
    id: `DF-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    ts: new Date().toISOString(),
    actor,
    entity: String(entity || 'Record'),
    field: String(field || 'value'),
    before: String(beforeVal ?? '—'),
    after: String(afterVal ?? '—')
  });
  writeJson(KEYS.auditDiffs, list.slice(0, 150));
}

function getDefaultI18nCopy() {
  return [
    { key: 'fee_approved_email', label: 'Fee Approved Email Subject', en: 'Your Fee Payment Has Been Approved', hi: 'आपका शुल्क भुगतान स्वीकृत कर दिया गया है' },
    { key: 'live_test_reminder', label: 'Live Test Reminder Banner', en: 'Your scheduled Live Test begins in 30 minutes.', hi: 'आपका निर्धारित लाइव टेस्ट 30 मिनट में शुरू होगा।' },
    { key: 'batch_expiry_alert', label: 'Batch Expiry Notice', en: 'Your batch validity expires soon. Renew to continue access.', hi: '' },
    { key: 'welcome_receipt', label: 'Payment Receipt Footer', en: 'Thank you for studying with RP Skill Portal.', hi: 'RP Skill पोर्टल के साथ पढ़ाई करने के लिए धन्यवाद।' }
  ];
}

function analyzePassageReadability(text) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  const words = clean.split(/\s+/).filter(Boolean);
  const sentences = clean.split(/[.!?।]+/).map((s) => s.trim()).filter(Boolean);
  const alphaWords = words.map((w) => w.replace(/[^a-zA-Z\u0900-\u097F]/g, '')).filter(Boolean);
  const avgLen = alphaWords.length ? alphaWords.reduce((s, w) => s + w.length, 0) / alphaWords.length : 0;
  const longWords = alphaWords.filter((w) => w.length >= 8);
  const jargonHits = alphaWords.filter((w) => w.length >= 11);
  const avgSent = sentences.length ? words.length / sentences.length : words.length;
  const rawScore = (avgLen * 11) + (avgSent * 0.9) + ((longWords.length / Math.max(1, alphaWords.length)) * 55);
  const score = Math.max(10, Math.min(100, Math.round(rawScore)));
  const tier = score >= 76 ? { label: 'Expert / Court', color: '#dc2626', recWpm: '80–95 WPM' }
    : score >= 58 ? { label: 'Hard / SSC High', color: '#d97706', recWpm: '90–105 WPM' }
    : score >= 40 ? { label: 'Moderate', color: '#0284c7', recWpm: '100–115 WPM' }
    : { label: 'Easy / Warmup', color: '#059669', recWpm: '110–130 WPM' };
  return {
    wordCount: words.length,
    sentenceCount: sentences.length || 1,
    avgWordLen: avgLen.toFixed(1),
    avgSentLen: avgSent.toFixed(1),
    longWordPct: alphaWords.length ? Math.round((longWords.length / alphaWords.length) * 100) : 0,
    sampleJargon: Array.from(new Set(jargonHits.map((w) => w.toLowerCase()))).slice(0, 8),
    score,
    tier
  };
}

let diffSearchTerm = '';
let proctorFilter = 'ALL';
let lastSandboxBackup = null;

function buildOpsV2Section() {
  const batches = getAllBatchesForSuite();
  const dripRules = readJson(KEYS.dripRules, []);
  const cadence = readJson(KEYS.feeCadence, { d7Before: true, dueDay: true, d3After: true, d7After: true, customNote: 'Kindly clear your remaining installment balance to keep uninterrupted batch access.' });
  const twoPerson = readJson(KEYS.twoPersonApprovals, []);
  const diffs = readJson(KEYS.auditDiffs, []);
  const filteredDiffs = !diffSearchTerm
    ? diffs
    : diffs.filter((d) => `${d.actor} ${d.entity} ${d.field} ${d.before} ${d.after}`.toLowerCase().includes(diffSearchTerm.toLowerCase()));
  const proctorDecisions = readJson(KEYS.proctorDecisions, {});
  const archivePol = readJson(KEYS.archivePolicy, { days: 60, lastRunAt: '', lastArchivedCount: 0 });
  const i18nRows = readJson(KEYS.i18nCopy, getDefaultI18nCopy());
  const holidays = readJson(KEYS.holidayCalendar, []);
  const sessions = readJson(KEYS.adminSessions, []);
  const sandboxOn = Boolean(readJson(KEYS.sandboxMode, false));
  const currentActor = String(window.portalState?.currentUser?.name || window.portalState?.currentUser?.email || 'Admin');

  // #2 Partial-payment eligible fees count
  const partialFees = getAllFees().filter((f) => {
    const st = String(f.Status || f.status || '').toLowerCase();
    const bal = Number(f.Balance || f.remainingBalance || 0);
    return (st.includes('partial') || st.includes('due') || st.includes('pending')) && bal > 0;
  });

  // #7 Proctor snapshot flags from history
  const flaggedEvents = getAllHistory()
    .map((h, i) => {
      const id = String(h.historyId || h.HistoryID || `PRC-${i}`);
      const switches = Number(h.tabSwitches ?? h.TabSwitches ?? h.proctorWarnings ?? 0);
      const isLive = Boolean(h.isLiveTest || h.IsLiveTest || String(h.examCategory || '').toLowerCase().includes('live'));
      if (!isLive && switches < 1) return null;
      if (switches < 1 && !proctorDecisions[id]) return null;
      return {
        id,
        student: h.userName || h.UserName || h.userId || 'Student',
        exam: h.examName || h.ExamName || 'Live Test',
        switches,
        date: h.Date || h.date,
        decision: proctorDecisions[id] || 'FLAGGED'
      };
    })
    .filter(Boolean)
    .filter((x) => proctorFilter === 'ALL' || x.decision === proctorFilter);

  // #8 Auto-archive dry-run count
  const cutoffMs = Date.now() - (Math.max(7, Number(archivePol.days || 60)) * 86400000);
  const oldLiveTests = getAllLiveTests().filter((lt) => {
    const eMs = new Date(lt.endTime || lt.startTime || 0).getTime();
    return !Number.isNaN(eMs) && eMs > 0 && eMs < cutoffMs;
  });
  const oldLogs = getAllAdminLogsForHeatmap().filter((lg) => {
    const ms = new Date(lg.Timestamp || lg.timestamp || lg.Date || lg.date || lg.ts || 0).getTime();
    return !Number.isNaN(ms) && ms > 0 && ms < cutoffMs;
  });

  // #11 Device / Browser Compatibility Telemetry
  const browserCounts = new Map();
  const screenRisk = { small: 0, normal: 0 };
  sessions.forEach((s) => {
    const dev = String(s.device || 'Unknown');
    browserCounts.set(dev, (browserCounts.get(dev) || 0) + 1);
    const w = parseInt(String(s.screen || '1280').split('×')[0], 10) || 1280;
    if (w < 420) screenRisk.small++;
    else screenRisk.normal++;
  });
  const telemetryRows = Array.from(browserCounts.entries()).sort((a, b) => b[1] - a[1]);

  // #9 Missing translations count
  const missingHi = i18nRows.filter((r) => !String(r.hi || '').trim()).length;

  return `
    <!-- #12 One-Click Demo / Staging Data Sandbox -->
    <div style="${cardStyle()} border-top:3px solid ${sandboxOn ? '#d97706' : '#059669'};">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-flask" style="color:${sandboxOn ? '#d97706' : '#059669'};"></i> 12. Demo / Staging Data Sandbox</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">
            Status: <strong style="color:${sandboxOn ? '#d97706' : '#059669'};">${sandboxOn ? 'SANDBOX ACTIVE (Isolated Demo Records)' : 'LIVE PRODUCTION VIEW'}</strong> — safely train new sub-admins without touching real records.
          </div>
        </div>
        <button type="button" class="btn btn-sm ${sandboxOn ? 'btn-danger' : 'btn-primary'}" onclick="window.asToggleDemoSandbox()">
          <i class="fa-solid ${sandboxOn ? 'fa-rotate-left' : 'fa-play'}"></i> ${sandboxOn ? 'Exit Sandbox & Restore' : 'Launch Demo Sandbox'}
        </button>
      </div>
    </div>

    <!-- #1 Batch Drip-Content Scheduler -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-droplet" style="color:var(--primary);"></i> 1. Batch Drip-Content Scheduler</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Schedule material unlocks relative to each student’s join day (Day 0, Day 3, Day 7, etc.).</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="text" id="as-drip-batch" class="form-control" list="as-tr-batches-list" placeholder="Batch Name" style="margin:0; min-height:32px; font-size:12px;">
        <input type="number" id="as-drip-day" class="form-control" placeholder="Unlock Day" min="0" value="7" style="margin:0; min-height:32px; font-size:12px;">
        <select id="as-drip-type" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
          <option value="Audio Dictation">Audio Dictation</option>
          <option value="PDF Set">PDF Notes Set</option>
          <option value="CBT Mock">CBT Mock Test</option>
          <option value="Typing Passage">Typing Passage</option>
        </select>
        <input type="text" id="as-drip-item" class="form-control" placeholder="Material Title / Tag" style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddDripRule()">Add Rule</button>
      </div>
      ${dripRules.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No drip rules scheduled yet.</div>` : dripRules.map((r) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
          <span><strong>Day +${r.unlockDay}</strong> · ${esc(r.batch)} — ${esc(r.item)} <small style="color:var(--primary);">(${esc(r.type)})</small></span>
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asRemoveDripRule('${esc(r.id)}')">Remove</button>
        </div>
      `).join('')}
    </div>

    <!-- #2 Fee Partial-Payment Reminder Cadence -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-bell-concierge" style="color:#d97706;"></i> 2. Fee Partial-Payment Reminder Cadence</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${partialFees.length} partial/due fee ledger entries currently eligible for reminder cadence.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asQueuePartialFeeReminders()"><i class="fa-solid fa-paper-plane"></i> Queue Batch Reminders</button>
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:12px; margin-bottom:8px; font-size:12px; font-weight:700;">
        <label style="display:inline-flex; gap:5px; align-items:center; margin:0;"><input type="checkbox" id="as-fc-7b" ${cadence.d7Before ? 'checked' : ''}> 7 Days Before Due</label>
        <label style="display:inline-flex; gap:5px; align-items:center; margin:0;"><input type="checkbox" id="as-fc-due" ${cadence.dueDay ? 'checked' : ''}> On Due Day</label>
        <label style="display:inline-flex; gap:5px; align-items:center; margin:0;"><input type="checkbox" id="as-fc-3a" ${cadence.d3After ? 'checked' : ''}> +3 Days Overdue</label>
        <label style="display:inline-flex; gap:5px; align-items:center; margin:0;"><input type="checkbox" id="as-fc-7a" ${cadence.d7After ? 'checked' : ''}> +7 Days Overdue</label>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <input type="text" id="as-fc-note" class="form-control" value="${esc(cadence.customNote)}" style="flex:1; min-width:220px; margin:0; min-height:34px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asSaveFeeCadence()">Save Cadence</button>
      </div>
    </div>

    <!-- #3 Passage Difficulty & Readability Analyzer -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-spell-check" style="color:#4f46e5;"></i> 3. Passage Difficulty &amp; Readability Analyzer</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Score any dictation passage by word length, rare/jargon terms, and sentence complexity before assigning WPM.</div>
        </div>
      </div>
      <textarea id="as-read-text" class="form-control" rows="3" placeholder="Paste an English or Hindi dictation passage here to evaluate difficulty..." style="font-size:12px; margin-bottom:8px;"></textarea>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunReadabilityAnalysis()"><i class="fa-solid fa-gauge"></i> Analyze Difficulty</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asLoadSamplePassage()">Load Sample</button>
      </div>
      <div id="as-read-result"></div>
    </div>

    <!-- #4 Admin Action Approval (Two-Person Rule) -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-user-check" style="color:#dc2626;"></i> 4. Admin Action Approval (Two-Person Rule)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Sensitive actions require a second distinct approver before execution.</div>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(160px, 1fr)); gap:8px; margin-bottom:10px;">
        <select id="as-2p-type" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
          <option value="Mass User Deletion">Mass User Deletion</option>
          <option value="Fee Waiver > ₹1,000">Fee Waiver &gt; ₹1,000</option>
          <option value="Role Upgrade to Admin">Role Upgrade to Admin</option>
          <option value="Global Data Purge">Global Data Purge</option>
        </select>
        <input type="text" id="as-2p-detail" class="form-control" placeholder="Target & reason..." style="margin:0; min-height:32px; font-size:12px;">
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asRequestTwoPersonAction()">Request Approval</button>
      </div>
      ${twoPerson.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No high-risk actions awaiting dual approval.</div>` : twoPerson.slice(0, 12).map((p) => {
        const sameUser = String(p.requestedBy || '').toLowerCase() === currentActor.toLowerCase();
        return `<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; padding:7px 10px; border-radius:8px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:5px;">
          <div><strong>${esc(p.type)}</strong> — ${esc(p.detail)} <small style="color:var(--text-muted);">by ${esc(p.requestedBy)} · ${esc(p.status)}</small></div>
          ${p.status === 'PENDING' ? `<div style="display:flex; gap:5px;">
            <button type="button" class="btn btn-success btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asResolveTwoPerson('${esc(p.id)}','APPROVED')" ${sameUser ? 'title="Cannot self-approve — use another admin account"' : ''}>Approve</button>
            <button type="button" class="btn btn-danger btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asResolveTwoPerson('${esc(p.id)}','REJECTED')">Reject</button>
          </div>` : `<strong style="color:${p.status === 'APPROVED' ? '#059669' : '#dc2626'};">${esc(p.status)}</strong>`}
        </div>`;
      }).join('')}
    </div>

    <!-- #5 Global Searchable Audit Diff Viewer -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-code-compare" style="color:#0284c7;"></i> 5. Global Searchable Audit Diff Viewer</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${diffs.length} before/after field changes tracked.</div>
        </div>
        <input id="as-audit-diff-search-input" type="text" class="form-control" value="${esc(diffSearchTerm)}" placeholder="Search actor, field, value..." oninput="window.asSearchAuditDiffs(this.value)" style="max-width:220px; margin:0; min-height:32px; font-size:12px;">
      </div>
      ${filteredDiffs.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No matching diff entries yet. Changes made in Power Suite tools record exact before/after diffs here automatically.</div>` : `
        <div style="max-height:200px; overflow-y:auto; display:flex; flex-direction:column; gap:5px;">
          ${filteredDiffs.slice(0, 30).map((d) => `<div style="padding:7px 9px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:11.5px;">
            <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
              <strong>${esc(d.entity)} · ${esc(d.field)}</strong>
              <small style="color:var(--text-muted);">${esc(d.actor)} · ${fmtDate(d.ts)}</small>
            </div>
            <div style="margin-top:3px;"><span style="color:#dc2626; text-decoration:line-through;">${esc(d.before)}</span> → <strong style="color:#059669;">${esc(d.after)}</strong></div>
          </div>`).join('')}
        </div>
      `}
    </div>

    <!-- #7 Live Test Proctor Snapshot Gallery -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-eye" style="color:#ea580c;"></i> 7. Live Test Proctor Snapshot Gallery</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Review flagged focus-loss / tab-switch events with one-click Clear Flag or Disqualify.</div>
        </div>
        <div style="display:flex; gap:5px; flex-wrap:wrap;">
          ${['ALL', 'FLAGGED', 'CLEARED', 'DISQUALIFIED'].map((st) => `<button type="button" class="btn btn-sm ${proctorFilter === st ? 'btn-primary' : 'btn-secondary'}" style="padding:2px 8px; font-size:11px;" onclick="window.asFilterProctor('${st}')">${st}</button>`).join('')}
        </div>
      </div>
      ${flaggedEvents.length === 0 ? `<div style="font-size:12px; color:#059669; font-weight:700;">No flagged proctor focus-loss events in this filter.</div>` : `
        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px;">
          ${flaggedEvents.slice(0, 12).map((ev) => `<div style="padding:9px; border-radius:9px; background:var(--background); border:1px solid ${ev.decision === 'DISQUALIFIED' ? '#dc2626' : (ev.decision === 'CLEARED' ? '#059669' : '#f59e0b')}; font-size:12px; display:flex; flex-direction:column; gap:5px;">
            <div style="display:flex; justify-content:space-between; gap:6px;"><strong>${esc(ev.student)}</strong><span style="font-weight:800; font-size:10.5px;">${esc(ev.decision)}</span></div>
            <div style="font-size:11px; color:var(--text-muted);">${esc(ev.exam)} · ${ev.switches} focus switch(es)</div>
            <div style="display:flex; gap:5px; margin-top:auto;">
              <button type="button" class="btn btn-success btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asSetProctorDecision('${esc(ev.id)}','CLEARED')">Clear Flag</button>
              <button type="button" class="btn btn-danger btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asSetProctorDecision('${esc(ev.id)}','DISQUALIFIED')">Disqualify</button>
            </div>
          </div>`).join('')}
        </div>
      `}
    </div>

    <!-- #8 Auto-Archive Completed Live Tests & Old Logs -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-box-archive" style="color:#64748b;"></i> 8. Auto-Archive Completed Live Tests &amp; Old Logs</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Dry-run: <strong>${oldLiveTests.length}</strong> ended test(s) &amp; <strong>${oldLogs.length}</strong> log(s) older than ${archivePol.days} days.${archivePol.lastRunAt ? ` Last archived: ${archivePol.lastArchivedCount} item(s).` : ''}</div>
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <input type="number" id="as-arch-days" class="form-control" value="${archivePol.days}" min="7" max="730" style="width:74px; margin:0; min-height:30px; font-size:12px;">
          <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSaveArchiveDays()">Set Days</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="window.asRunAutoArchive()">Archive to Trash</button>
        </div>
      </div>
    </div>

    <!-- #9 Multi-Language Admin Copy & Notification Editor -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-language" style="color:#7c3aed;"></i> 9. Multi-Language Admin Copy Editor (EN / HI)</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">${i18nRows.length} templates · <strong style="color:${missingHi ? '#d97706' : '#059669'};">${missingHi} missing Hindi translation(s)</strong>.</div>
        </div>
      </div>
      <div style="display:flex; flex-direction:column; gap:8px;">
        ${i18nRows.map((row) => `<div style="padding:8px 10px; border-radius:8px; background:var(--background); border:1px solid ${!String(row.hi || '').trim() ? '#f59e0b' : 'var(--border)'}; font-size:12px;">
          <div style="display:flex; justify-content:space-between; margin-bottom:5px;">
            <strong>${esc(row.label)}</strong>
            ${!String(row.hi || '').trim() ? '<span style="color:#d97706; font-weight:800; font-size:10.5px;">Missing HI</span>' : '<span style="color:#059669; font-weight:800; font-size:10.5px;">Complete</span>'}
          </div>
          <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:8px;">
            <input type="text" class="form-control" value="${esc(row.en)}" placeholder="English copy" onblur="window.asSaveI18nField('${esc(row.key)}','en',this.value)" style="margin:0; min-height:32px; font-size:12px;">
            <input type="text" class="form-control" value="${esc(row.hi)}" placeholder="हिंदी अनुवाद (Hindi copy)" onblur="window.asSaveI18nField('${esc(row.key)}','hi',this.value)" style="margin:0; min-height:32px; font-size:12px;">
          </div>
        </div>`).join('')}
      </div>
    </div>

    <!-- #10 Institute Holiday & Academic Calendar Sync -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-calendar-days" style="color:#0d9488;"></i> 10. Institute Holiday &amp; Academic Calendar Sync</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">One-click sync adds institute holidays directly into Batch Attendance Overrides.</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.asSyncHolidaysToAttendance()" ${holidays.length ? '' : 'disabled'}><i class="fa-solid fa-rotate"></i> Sync to Attendance</button>
      </div>
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(140px, 1fr)); gap:8px; margin-bottom:10px;">
        <input type="date" id="as-hol-date" class="form-control" value="${new Date().toISOString().slice(0, 10)}" style="margin:0; min-height:32px; font-size:12px;">
        <input type="text" id="as-hol-name" class="form-control" placeholder="Holiday / Event Name" style="margin:0; min-height:32px; font-size:12px;">
        <select id="as-hol-batch" class="form-control" style="margin:0; min-height:32px; font-size:12px;">
          <option value="ALL">All Batches</option>
          ${batches.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-primary btn-sm" onclick="window.asAddHoliday()">Add Holiday</button>
      </div>
      ${holidays.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">No institute holidays added yet.</div>` : holidays.map((h) => `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 10px; border-radius:7px; background:var(--background); border:1px solid var(--border); font-size:12px; margin-bottom:4px;">
          <span><strong>${esc(h.date)}</strong> — ${esc(h.name)} <small style="color:var(--text-muted);">(${esc(h.batch)})</small></span>
          <button type="button" class="btn btn-secondary btn-sm" style="padding:2px 8px; font-size:10.5px;" onclick="window.asRemoveHoliday('${esc(h.id)}')">Delete</button>
        </div>
      `).join('')}
    </div>

    <!-- #11 Device / Browser Compatibility Telemetry -->
    <div style="${cardStyle()}">
      <div style="${headStyle()}">
        <div>
          <h5 style="margin:0; font-size:14.5px; font-weight:800; color:var(--secondary);"><i class="fa-solid fa-microchip" style="color:var(--primary);"></i> 11. Device &amp; Browser Compatibility Telemetry</h5>
          <div style="font-size:11.5px; color:var(--text-muted);">Aggregated anonymized client stats across ${sessions.length} recorded workspace session(s) · Small mobile (&lt;420px): <strong>${screenRisk.small}</strong>.</div>
        </div>
      </div>
      ${telemetryRows.length === 0 ? `<div style="font-size:12px; color:var(--text-muted);">Current browser: <strong>${esc(getCurrentBrowserSummary())}</strong>.</div>` : telemetryRows.map(([dev, cnt]) => {
        const pct = Math.round((cnt / Math.max(1, sessions.length)) * 100);
        return `<div style="margin-bottom:6px;">
          <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700;"><span>${esc(dev)}</span><span>${cnt} (${pct}%)</span></div>
          <div style="height:7px; background:var(--background); border-radius:999px; overflow:hidden; border:1px solid var(--border); margin-top:2px;"><div style="height:100%; width:${pct}%; background:var(--primary);"></div></div>
        </div>`;
      }).join('')}
    </div>
  `;
}

// ---- Handlers for Automation & Ops+ Suite ----

window.asAddDripRule = function () {
  const batch = (document.getElementById('as-drip-batch')?.value || 'RP-Trail').trim();
  const unlockDay = Math.max(0, Number(document.getElementById('as-drip-day')?.value || 0));
  const type = document.getElementById('as-drip-type')?.value || 'Audio Dictation';
  const item = (document.getElementById('as-drip-item')?.value || '').trim();
  if (!item) return toast('Enter a material title or tag.');
  const list = readJson(KEYS.dripRules, []);
  list.push({ id: `DR-${Date.now()}`, batch, unlockDay, type, item });
  list.sort((a, b) => a.unlockDay - b.unlockDay);
  writeJson(KEYS.dripRules, list);
  recordAuditDiff('Drip Scheduler', `${batch} Day+${unlockDay}`, 'None', item);
  toast(`Added drip rule: Day +${unlockDay} for ${batch}.`);
  window.renderAdminPowerSuite('ops-v2');
};

window.asRemoveDripRule = function (id) {
  const list = readJson(KEYS.dripRules, []);
  writeJson(KEYS.dripRules, list.filter((x) => x.id !== id));
  window.renderAdminPowerSuite('ops-v2');
};

window.asSaveFeeCadence = function () {
  const next = {
    d7Before: Boolean(document.getElementById('as-fc-7b')?.checked),
    dueDay: Boolean(document.getElementById('as-fc-due')?.checked),
    d3After: Boolean(document.getElementById('as-fc-3a')?.checked),
    d7After: Boolean(document.getElementById('as-fc-7a')?.checked),
    customNote: (document.getElementById('as-fc-note')?.value || '').trim()
  };
  const prev = readJson(KEYS.feeCadence, {});
  writeJson(KEYS.feeCadence, next);
  recordAuditDiff('Fee Cadence', 'Reminder Rules', JSON.stringify(prev.dueDay), JSON.stringify(next.dueDay));
  toast('Partial-payment reminder cadence saved.');
};

window.asQueuePartialFeeReminders = function () {
  const partial = getAllFees().filter((f) => Number(f.Balance || f.remainingBalance || 0) > 0);
  if (!partial.length) return toast('No partial-payment balances found.');
  partial.slice(0, 25).forEach((f) => {
    recordAlertDeliveryLog({ channel: 'Email', recipient: f.Email || f.UserID || f.Name || 'Student', subject: 'Installment Balance Reminder', status: 'sent' });
  });
  toast(`Queued ${Math.min(25, partial.length)} partial-payment reminders in Alert Log.`);
};

window.asLoadSamplePassage = function () {
  const el = document.getElementById('as-read-text');
  if (el) el.value = 'Honourable Members of the Parliament, the comprehensive implementation of administrative reforms requires consistent accountability, transparent governance, and measurable institutional modernization across every constitutional department.';
  window.asRunReadabilityAnalysis();
};

window.asRunReadabilityAnalysis = function () {
  const text = document.getElementById('as-read-text')?.value || '';
  const box = document.getElementById('as-read-result');
  if (!box) return;
  const res = analyzePassageReadability(text);
  if (!res) { box.innerHTML = '<div style="font-size:12px; color:#d97706;">Paste a passage first.</div>'; return; }
  const safeColor = /^#[0-9a-fA-F]{3,8}$/.test(String(res.tier.color || '')) ? res.tier.color : '#2563eb';
  box.innerHTML = `<div style="padding:10px; border-radius:9px; background:var(--background); border:1px solid ${safeColor}; font-size:12px;">
    <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px; margin-bottom:5px;">
      <span>Difficulty: <strong style="color:${safeColor};">${esc(res.tier.label)} (${Number(res.score) || 0}/100)</strong></span>
      <span>Recommended Target: <strong style="color:var(--primary);">${esc(res.tier.recWpm)}</strong></span>
    </div>
    <div style="color:var(--text-muted);">${Number(res.wordCount) || 0} words · ${Number(res.sentenceCount) || 0} sentence(s) · Avg word ${Number(res.avgWordLen) || 0} chars · Long words (8+ chars): ${Number(res.longWordPct) || 0}%</div>
    ${res.sampleJargon.length ? `<div style="margin-top:4px; font-size:11px;">Complex terms: <strong>${res.sampleJargon.map(esc).join(', ')}</strong></div>` : ''}
  </div>`;
};

window.asRequestTwoPersonAction = function () {
  const type = document.getElementById('as-2p-type')?.value || 'Sensitive Action';
  const detail = (document.getElementById('as-2p-detail')?.value || '').trim();
  if (!detail) return toast('Provide target and reason.');
  const requestedBy = String(window.portalState?.currentUser?.name || window.portalState?.currentUser?.email || 'Admin');
  const list = readJson(KEYS.twoPersonApprovals, []);
  list.unshift({ id: `TP-${Date.now()}`, type, detail, requestedBy, status: 'PENDING', ts: new Date().toISOString() });
  writeJson(KEYS.twoPersonApprovals, list);
  recordAuditDiff('Two-Person Approval', type, 'None', `PENDING (${detail})`);
  toast('Dual-approval request created.');
  window.renderAdminPowerSuite('ops-v2');
};

window.asResolveTwoPerson = function (id, status) {
  const list = readJson(KEYS.twoPersonApprovals, []);
  const item = list.find((x) => x.id === id);
  if (!item) return;
  const actor = String(window.portalState?.currentUser?.name || window.portalState?.currentUser?.email || 'Admin');
  if (status === 'APPROVED' && String(item.requestedBy).toLowerCase() === actor.toLowerCase()) {
    return toast('Two-person rule: a different admin must approve this action.');
  }
  const prev = item.status;
  item.status = status;
  item.reviewedBy = actor;
  writeJson(KEYS.twoPersonApprovals, list);
  recordAuditDiff('Two-Person Approval', item.type, prev, status);
  toast(`Action marked ${status}.`);
  window.renderAdminPowerSuite('ops-v2');
};

let _asDiffSearchTimer = null;
window.asSearchAuditDiffs = function (q) {
  diffSearchTerm = String(q || '');
  if (_asDiffSearchTimer) clearTimeout(_asDiffSearchTimer);
  _asDiffSearchTimer = setTimeout(() => {
    window.renderAdminPowerSuite('ops-v2');
    const el = document.getElementById('as-audit-diff-search-input');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (_e) {}
    }
  }, 180);
};

window.asFilterProctor = function (f) {
  proctorFilter = f || 'ALL';
  window.renderAdminPowerSuite('ops-v2');
};

window.asSetProctorDecision = function (id, decision) {
  const map = readJson(KEYS.proctorDecisions, {});
  const prev = map[id] || 'FLAGGED';
  map[id] = decision;
  writeJson(KEYS.proctorDecisions, map);
  recordAuditDiff('Proctor Gallery', id, prev, decision);
  toast(`Proctor event marked ${decision}.`);
  window.renderAdminPowerSuite('ops-v2');
};

window.asSaveArchiveDays = function () {
  const days = Math.max(7, Math.min(730, Number(document.getElementById('as-arch-days')?.value || 60)));
  const prev = readJson(KEYS.archivePolicy, { days: 60 });
  writeJson(KEYS.archivePolicy, { ...prev, days });
  recordAuditDiff('Archive Policy', 'Retention Days', prev.days, days);
  toast(`Retention window set to ${days} days.`);
  window.renderAdminPowerSuite('ops-v2');
};

window.asRunAutoArchive = function () {
  const pol = readJson(KEYS.archivePolicy, { days: 60 });
  const cutoff = Date.now() - (Math.max(7, Number(pol.days || 60)) * 86400000);
  const oldTests = getAllLiveTests().filter((lt) => {
    const ms = new Date(lt.endTime || lt.startTime || 0).getTime();
    return !Number.isNaN(ms) && ms > 0 && ms < cutoff;
  });
  oldTests.forEach((lt) => window.pushToAdminTrashBin('Archived Live Test', lt.title || lt.id, lt));
  writeJson(KEYS.archivePolicy, { ...pol, lastRunAt: new Date().toISOString(), lastArchivedCount: oldTests.length });
  recordAuditDiff('Auto-Archive', 'Run', 'Active', `${oldTests.length} archived`);
  toast(`Archived ${oldTests.length} old live test(s) into Trash Bin.`);
  window.renderAdminPowerSuite('ops-v2');
};

window.asSaveI18nField = function (key, lang, val) {
  const list = readJson(KEYS.i18nCopy, getDefaultI18nCopy());
  const row = list.find((r) => r.key === key);
  if (!row) return;
  const prev = row[lang];
  row[lang] = String(val || '').trim();
  writeJson(KEYS.i18nCopy, list);
  if (prev !== row[lang]) {
    recordAuditDiff('Copy Editor', `${key}.${lang}`, prev, row[lang]);
    toast(`Saved ${lang.toUpperCase()} copy for "${row.label}".`);
  }
};

window.asAddHoliday = function () {
  const date = document.getElementById('as-hol-date')?.value || '';
  const name = (document.getElementById('as-hol-name')?.value || '').trim();
  const batch = document.getElementById('as-hol-batch')?.value || 'ALL';
  if (!date || !name) return toast('Enter holiday date and name.');
  const list = readJson(KEYS.holidayCalendar, []);
  list.push({ id: `HOL-${Date.now()}`, date, name, batch });
  list.sort((a, b) => a.date.localeCompare(b.date));
  writeJson(KEYS.holidayCalendar, list);
  recordAuditDiff('Holiday Calendar', date, 'None', `${name} (${batch})`);
  toast(`Added holiday "${name}".`);
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asRemoveHoliday = function (id) {
  const list = readJson(KEYS.holidayCalendar, []);
  writeJson(KEYS.holidayCalendar, list.filter((h) => h.id !== id));
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asSyncHolidaysToAttendance = function () {
  const holidays = readJson(KEYS.holidayCalendar, []);
  const overrides = readJson(KEYS.attendanceOverrides, []);
  let added = 0;
  holidays.forEach((h) => {
    const exists = overrides.some((o) => o.date === h.date && o.batch === h.batch && o.type === 'HOLIDAY');
    if (!exists) {
      overrides.unshift({ id: `AO-HOL-${Date.now()}-${added}`, date: h.date, batch: h.batch, type: 'HOLIDAY', note: h.name });
      added++;
    }
  });
  writeJson(KEYS.attendanceOverrides, overrides);
  recordAuditDiff('Holiday Sync', 'Attendance Overrides', 'Out of sync', `+${added} synced`);
  toast(`Synced ${added} new holiday(s) into Attendance Overrides.`);
  window.renderAdminPowerSuite('helpdesk-safety');
};

window.asToggleDemoSandbox = function () {
  const currentlyOn = Boolean(readJson(KEYS.sandboxMode, false));
  const adm = getAdminData();
  if (!currentlyOn) {
    lastSandboxBackup = {
      users: Array.isArray(adm.users) ? adm.users : [],
      materials: Array.isArray(adm.materials) ? adm.materials : []
    };
    adm.users = [
      { UserID: 'DEMO-01', Name: 'Demo Student A', Email: 'demo.a@example.com', Batch: 'Demo-Batch', Role: 'user' },
      { UserID: 'DEMO-02', Name: 'Demo Student B', Email: 'demo.b@example.com', Batch: 'Demo-Batch', Role: 'user' }
    ];
    adm.materials = [
      { ID: 'DM-01', Title: 'Demo Dictation Passage (80 WPM)', AudioUrl: 'https://example.com/demo.mp3' }
    ];
    writeJson(KEYS.sandboxMode, true);
    toast('Demo Sandbox ENABLED — using isolated sample records.');
  } else {
    if (lastSandboxBackup) {
      adm.users = lastSandboxBackup.users;
      adm.materials = lastSandboxBackup.materials;
      lastSandboxBackup = null;
    }
    writeJson(KEYS.sandboxMode, false);
    toast('Exited Demo Sandbox — restored live admin records.');
  }
  window.renderAdminPowerSuite('ops-v2');
};

if (typeof window !== 'undefined' && !window.__rpAdminPaletteKeyBound) {
  window.__rpAdminPaletteKeyBound = true;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
      const role = getCurrentRole();
      if (['admin', 'superadmin'].includes(role)) {
        e.preventDefault();
        window.openAdminCommandPalette();
      }
    } else if (e.key === 'Escape') {
      const m = document.getElementById('rp-admin-cmd-palette');
      if (m) m.style.display = 'none';
    }
  });
}
