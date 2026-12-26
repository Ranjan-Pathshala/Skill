import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  evaluateMemberBatchAccess,
  isMemberAllowedForMaterialBatch,
  evaluateTestReattemptPermission,
} from './permissions.ts';

const readText = (relPath: string): string =>
  fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

test('browser PDF watermarking supports up to 400 MB with desktop RAM warning and zero server watermark fallback', () => {
  const typingSrc = readText('src/features/typingAndEvaluation.js');
  const wmEngineSrc = readText('src/utils/pdfWatermark.ts');
  const configSrc = readText('src/core/config.ts');
  const serverSrc = readText('server.ts');

  assert.match(typingSrc, /const STREAM_IMMEDIATE_PDF_BYTES = 400 \* 1024 \* 1024;/);
  assert.match(typingSrc, /const MAX_IN_PAGE_WATERMARK_PDF_BYTES = 400 \* 1024 \* 1024;/);
  assert.doesNotMatch(typingSrc, /tryServerWatermarkPdfDownload|resolveWatermarkServerUrl/);
  assert.doesNotMatch(configSrc, /resolveWatermarkServerUrl/);
  assert.doesNotMatch(serverSrc, /\/api\/watermark-pdf/);
  assert.match(typingSrc, /150 \* 1024 \* 1024/);
  assert.match(typingSrc, /Watermarking large PDF in browser/);
  assert.doesNotMatch(wmEngineSrc, /getDocument\(\{\s*data:\s*rawBytes\.slice\(\)/);
  assert.match(wmEngineSrc, /yieldEvery = totalPages >= 100 \? 8 : 15/);
});

test('all staff (admin, restricted admin, monitor) are treated as normal users for paid batch access until they buy', () => {
  // evaluateMemberBatchAccess
  assert.equal(evaluateMemberBatchAccess({ userRole: 'admin', userBatches: 'RP-Trail', materialBatch: 'Paid-Steno-Batch' }), false);
  assert.equal(evaluateMemberBatchAccess({ userRole: 'monitor', userBatches: 'RP-Trail', materialBatch: 'Paid-Steno-Batch' }), false);
  assert.equal(evaluateMemberBatchAccess({ userRole: 'admin', userBatches: 'RP-Trail, Paid-Steno-Batch', materialBatch: 'Paid-Steno-Batch' }), true);
  assert.equal(evaluateMemberBatchAccess({ userRole: 'superadmin', userBatches: 'RP-Trail', materialBatch: 'Paid-Steno-Batch' }), true);

  // isMemberAllowedForMaterialBatch
  assert.equal(
    isMemberAllowedForMaterialBatch({ role: 'admin', batch: 'RP-Trail', isMemberAllAccess: true }, 'Paid-Steno-Batch'),
    false,
  );
  assert.equal(
    isMemberAllowedForMaterialBatch({ role: 'monitor', batch: 'RP-Trail' }, 'Paid-Steno-Batch'),
    false,
  );
  assert.equal(
    isMemberAllowedForMaterialBatch({ role: 'admin', batch: 'RP-Trail, Paid-Steno-Batch' }, 'Paid-Steno-Batch'),
    true,
  );
  assert.equal(
    isMemberAllowedForMaterialBatch({ role: 'admin', batch: 'RP-Trail' }, 'RP-Trail'),
    true,
  );
  assert.equal(
    isMemberAllowedForMaterialBatch({ role: 'superadmin', batch: 'RP-Trail' }, 'Paid-Steno-Batch'),
    true,
  );

  // evaluateTestReattemptPermission
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: { role: 'admin', batch: 'RP-Trail' },
      hasAttempted: true,
      moduleType: 'typingtest',
      materialTargetBatch: 'Paid-Steno-Batch',
    }).allowed,
    false,
  );
  assert.equal(
    evaluateTestReattemptPermission({
      userObj: { role: 'superadmin', batch: 'RP-Trail' },
      hasAttempted: true,
      moduleType: 'typingtest',
      materialTargetBatch: 'Paid-Steno-Batch',
    }).allowed,
    true,
  );

  // Student learning tabs in typingAndEvaluation.js & mediaAndDictation.js no longer auto-bypass for admin
  const typingSrc = readText('src/features/typingAndEvaluation.js');
  const mediaSrc = readText('src/features/mediaAndDictation.js');
  assert.match(typingSrc, /const isAdminTabContext = String\(portalState\.activeTab \|\| ''\)\.toLowerCase\(\) === 'admin';/);
  assert.match(mediaSrc, /const isLauncherSuperadmin = launcherRoleLow === 'superadmin';/);
});

test('staff Office/WFH/Hybrid WorkMode selector, save flow, badge, and backend persistence are wired', () => {
  const modalHtml = readText('src/templates/modals/enterprise-modals.html');
  const adminJs = readText('src/features/adminPanel.js');
  const codeGs = readText('backend/Code.gs');

  assert.match(modalHtml, /id="admin-edit-user-work-mode"/);
  assert.match(modalHtml, /<option value="Office">Office \(In-Office\)<\/option>/);
  assert.match(modalHtml, /<option value="WFH">Home \(WFH\)<\/option>/);
  assert.match(modalHtml, /<option value="Hybrid">Hybrid \(Office \+ Home\)<\/option>/);
  assert.match(adminJs, /const wmSel = document\.getElementById\('admin-edit-user-work-mode'\);/);
  assert.match(adminJs, /workMode,\s*\n\s*workShift\s*\n\s*\}\);/);
  assert.match(adminJs, /WorkMode: workMode,/);
  assert.match(adminJs, /WorkShift: workShift,/);
  assert.match(modalHtml, /id="admin-edit-user-work-shift"/);
  assert.match(codeGs, /safeUser\.WorkMode =/);
  assert.match(codeGs, /safeUser\.WorkShift =/);
  assert.match(codeGs, /prefs\.workMode = 'Office';/);
  assert.match(codeGs, /prefs\.workMode = 'WFH';/);
  assert.match(codeGs, /prefs\.workMode = 'Hybrid';/);
});

test('paid/server-only bloat is deleted with code while KEEP features and new free-hosting tools are wired', () => {
  const adminHtml = readText('src/templates/views/admin.html');
  const adminJs = readText('src/features/adminPanel.js');
  const apiJs = readText('src/features/apiAndCore.js');
  const typingJs = readText('src/features/typingAndEvaluation.js');
  const mediaJs = readText('src/features/mediaAndDictation.js');
  const feesJs = readText('src/features/feesAndBilling.js');
  const lazyJs = readText('src/utils/lazyScripts.ts');
  const viteCfg = readText('vite.config.ts');
  const bookStoreJs = readText('src/features/bookStore.js');
  const codeGs = readText('backend/Code.gs');
  const serverSrc = readText('server.ts');
  const envEx = readText('.env.example');

  // Hard-deleted files
  assert.equal(fs.existsSync(path.join(process.cwd(), 'Dockerfile')), false);
  assert.equal(fs.existsSync(path.join(process.cwd(), 'public/sw.js')), false);

  // Add-to-Home-Screen KEPT
  assert.equal(fs.existsSync(path.join(process.cwd(), 'public/manifest.json')), true);
  assert.match(apiJs, /rp-pwa-install-guide-modal/);

  // Paid/server-only features removed with code (not just hidden)
  assert.match(adminHtml, /id="admin-mandatory-mobile-verify-chk"/);
  assert.doesNotMatch(adminHtml, /admin-whatsapp-webhook-url/);
  assert.doesNotMatch(adminHtml, /admin-proctor-autopoll-btn|admin-live-proctoring-monitor-card/);
  assert.doesNotMatch(adminJs, /loadAdminWhatsAppGatewayConfig|saveAdminWhatsAppGatewayConfig|refreshAdminLiveProctoringMonitor|toggleAdminProctoringAutoPoll/);
  assert.doesNotMatch(feesJs, /ensureRazorpay|fetchPaymentGatewayConfig|payStudentFeeViaRazorpay/);
  assert.doesNotMatch(lazyJs, /ensureRazorpay|checkout\.razorpay\.com/);
  assert.doesNotMatch(serverSrc, /\/api\/payment-gateway|\/api\/payment-webhook|\/api\/proctoring-heartbeat|\/api\/live-test-reminders|\/api\/weekly-error-trend/);
  assert.doesNotMatch(codeGs, /handleGetWhatsAppGatewayConfig|handleSaveWhatsAppGatewayConfig|handleTestAlertWebhook|RAZORPAY_INTERNAL_APPROVAL_SECRET|FRANCHISE_BRANCHES_JSON/);
  assert.doesNotMatch(envEx, /RAZORPAY_|VITE_WATERMARK_SERVER_URL|ALLOWED_WATERMARK_ORIGINS|^APPS_SCRIPT_URL=/m);
  assert.match(viteCfg, /rp-build-id/);

  // New free-hosting & staff compliance tools
  assert.match(adminHtml, /id="admin-filter-user-work-mode"/);
  assert.match(adminHtml, /id="admin-staff-batch-audit-result"/);
  assert.match(adminHtml, /id="admin-free-host-quota-bar"/);
  assert.match(adminHtml, /id="admin-backend-version-badge"/);
  assert.match(adminJs, /export function auditStaffBatchCompliance/);
  assert.match(adminJs, /export async function revokeUnpaidStaffBatchesNow/);
  assert.match(adminJs, /export function refreshFreeHostQuotaBar/);
  assert.match(codeGs, /var BACKEND_SCHEMA_VERSION =/);
  assert.match(codeGs, /function handleGetFreeHostHealthAndQuota\(payload\)/);
  assert.match(codeGs, /function handleRevokeUnpaidStaffBatches\(payload\)/);
  assert.match(apiJs, /EXPECTED_BACKEND_SCHEMA_VERSION/);
  assert.match(apiJs, /showBackendHealthRetryBanner/);
  assert.match(mediaJs, /navigateTo\('buy-plans'\)/);
  assert.match(typingJs, /navigateTo\('buy-plans'\)/);

  // User KEEP features verified present
  assert.match(adminJs, /bulkOnboardStudentsCsv/);
  assert.match(adminJs, /archiveOldActivityLogs|getActivityArchivalStatus/);
  assert.match(codeGs, /function archiveOldTestHistoryRows|archiveOldActivityLogs/);
  assert.match(codeGs, /function handleLogActivity/);
  assert.ok(bookStoreJs.length > 5000);
});

test('Admin Panel Authentication Required loop is prevented in iframe preview and static GitHub Pages/A2HS sessions', () => {
  const apiJs = readText('src/features/apiAndCore.js');
  const adminJs = readText('src/features/adminPanel.js');
  const codeGs = readText('backend/Code.gs');

  assert.match(apiJs, /if \(portalState\.currentUser && hasActivePortalSession\(portalState\.currentUser\)\)/);
  assert.match(apiJs, /const hasCookieSessionMarker = Boolean\(!requestSessionToken && portalState\.currentUser && portalState\.currentUser\._cookieSession === true\);/);
  assert.match(apiJs, /!isCookieSessionWithoutClientTokenCatch/);
  assert.match(apiJs, /const isMissingSessionAuthError = Boolean\(/);
  assert.match(adminJs, /window\.hasActivePortalSession\(portalState\.currentUser\)/);
  assert.match(codeGs, /reason: 'MISSING_SESSION',\s*\n\s*message: 'Authentication Required\. Please Sign In To Access This Feature\.'/);
  assert.match(codeGs, /token: staffNeeds2faNow \? '' : sessionToken,\s*\n\s*sessionToken: staffNeeds2faNow \? '' : sessionToken,/);
});

test('Attendance Matrix is kept, unused Supabase matcher removed, and renewal/URL check/staff purchase tags are wired', () => {
  const adminHtml = readText('src/templates/views/admin.html');
  const adminJs = readText('src/features/adminPanel.js');
  const apiJs = readText('src/features/apiAndCore.js');
  const authJs = readText('src/features/authAndNavigation.js');
  const feesJs = readText('src/features/feesAndBilling.js');
  const booksJs = readText('src/features/bookStore.js');
  const mediaJs = readText('src/features/mediaAndDictation.js');

  // Attendance Matrix KEPT
  assert.match(adminJs, /if \(subTab === 'attendance-matrix'\)/);

  // Unused Supabase URL matcher removed
  assert.doesNotMatch(mediaJs, /supabase\.co|supabase\.in/);

  // 23h static session renewal reminder
  assert.match(authJs, /rp_static_login_ts_v1/);
  assert.match(apiJs, /export function checkStaticSessionRenewalReminder/);
  assert.match(apiJs, /rp-session-renew-banner/);

  // One-click Backend URL check
  assert.match(adminHtml, /checkDeployedBackendUrl\(\)/);
  assert.match(adminHtml, /id="admin-backend-url-check-result"/);
  assert.match(adminJs, /export async function checkDeployedBackendUrl/);

  // Staff purchase tags & filters on Fee Ledger and Book Orders
  assert.match(feesJs, /id="admin-fee-ledger-staff-only-chk"/);
  assert.match(feesJs, /window\.renderAdminLedgerRowsOnly = renderAdminLedgerRowsOnly/);
  assert.match(feesJs, /STAFF · \$\{escapeHtml\(staffRole\.toUpperCase\(\)\)\}/);
  assert.match(adminHtml, /<option value="staff">Staff Orders Only<\/option>/);
  assert.match(booksJs, /STAFF · \$\{escapeHtml\(staffRole\.toUpperCase\(\)\)\}/);
});

test('local-only Power Suite tools removed, duplicate OTP boxes hidden by default, and live free-host additions wired', () => {
  const suiteJs = readText('src/utils/adminSuite2026.js');
  const codeGs = readText('backend/Code.gs');
  const rbacTs = readText('src/utils/rbac.ts');
  const adminHtml = readText('src/templates/views/admin.html');
  const adminJs = readText('src/features/adminPanel.js');
  const authHtml = readText('src/templates/views/auth.html');
  const dashHtml = readText('src/templates/views/dashboard.html');
  const profHtml = readText('src/templates/views/profile.html');

  // Removed local-only Power Suite tools & handlers
  assert.doesNotMatch(
    suiteJs,
    /asSnapshotMaterialsNow|asExportMaterialSnapshot|asRollbackMaterialSnapshot|asUpdateEmailQuotaLimit|asSyncEmailQuotaFromLogs|asRenderSandboxPreview|asExportCompliancePack|asCalcTransferProRata|asExecuteBatchTransfer|asExportTransfersCsv/,
  );
  assert.doesNotMatch(codeGs, /rp_admin_suite_v1_material_versions|rp_admin_suite_v1_email_quota|rp_admin_suite_v1_batch_transfers/);

  // Dead secondary OTP boxes removed completely; unified MFA mobile OTP group hidden by default
  assert.doesNotMatch(authHtml, /id="forget-wa-otp-group"/);
  assert.match(authHtml, /id="mfa-mobile-otp-group"[^>]*display:\s*none/);
  assert.doesNotMatch(dashHtml, /id="inportal-wa-verify-otp-input"/);
  assert.doesNotMatch(profHtml, /id="prof-update-wa-otp-input"/);

  // Backend & RBAC: staff shift check-in/out + Google Sheets-synced holidays & trash bin
  assert.match(codeGs, /function handleStaffCheckInOut\(payload\)/);
  assert.match(codeGs, /function handleGetStaffAttendanceLogs\(payload\)/);
  assert.match(codeGs, /function handleGetSharedHolidays\(payload\)/);
  assert.match(codeGs, /function handleSaveSharedHoliday\(payload\)/);
  assert.match(codeGs, /function handleGetServerTrashBin\(payload\)/);
  assert.match(codeGs, /function handlePushServerTrashItem\(payload\)/);
  assert.match(codeGs, /emailDailyLimitHint/);
  assert.match(rbacTs, /'getSharedHolidays'/);
  assert.match(rbacTs, /'getServerTrashBin'/);

  // Admin UI: automatic schema mismatch banner, live daily email quota meter, Staff Shifts panel
  assert.match(adminHtml, /id="admin-schema-mismatch-banner"/);
  assert.match(adminHtml, /id="admin-daily-email-quota-meter"/);
  assert.match(adminHtml, /id="admin-staff-shifts-panel"/);
  assert.match(adminJs, /export async function loadStaffAttendanceLogs/);
  assert.match(adminJs, /export async function submitStaffShiftAction/);
});

test('Task-only staff removals and additions: dead keys gone, per-job guard enforced, presets & My Shift wired, quick replies synced, quota buffer active', () => {
  const codeGs = readText('backend/Code.gs');
  const suiteJs = readText('src/utils/adminSuite2026.js');
  const apiJs = readText('src/features/apiAndCore.js');
  const coreModals = readText('src/templates/modals/core-modals.html');
  const adminHtml = readText('src/templates/views/admin.html');
  const adminJs = readText('src/features/adminPanel.js');
  const videoJs = readText('src/features/videoAndTutor.js');
  const rbacTs = readText('src/utils/rbac.ts');
  const serverTs = readText('server.ts');

  // 1. Dead keys & legacy aliases removed
  assert.doesNotMatch(
    codeGs,
    /rp_admin_suite_v1_admin_sessions|rp_admin_suite_v1_alert_logs|rp_admin_suite_v1_user_opt_outs|rp_admin_suite_v1_maintenance_windows|rp_admin_suite_v1_approval_queue|rp_admin_suite_v1_courier_tracking|rp_admin_suite_v1_refund_sla|rp_admin_suite_v1_ticket_sla|rp_admin_suite_v1_csv_import_log|rp_admin_suite_v1_role_templates/,
  );
  assert.doesNotMatch(suiteJs, /asCopyRoleTemplate|getDefaultRoleTemplates|Role Templates Quick Copy/);
  assert.doesNotMatch(apiJs, /sendWhatsAppOtp|verifyWhatsAppOtp/);
  assert.doesNotMatch(videoJs, /seedRichDemoDataIfNeeded/);
  assert.match(videoJs, /export function ensurePortalDataArrays/);

  // 2. Execute extracted checkAdminActionPermission_ logic directly
  const mapMatch = codeGs.match(/var ADMIN_ACTION_REQUIRED_PERMS_ = \{[\s\S]*?\n\};/);
  const parseFnMatch = codeGs.match(/function parseAdminPermissionSubtabsServer_[\s\S]*?\n\}/);
  const checkFnMatch = codeGs.match(/function checkAdminActionPermission_[\s\S]*?\n\}/);
  assert.ok(mapMatch && parseFnMatch && checkFnMatch, 'Permission guard helpers must exist in Code.gs');
  const evalPermGuard = new Function(`${mapMatch[0]}\n${parseFnMatch[0]}\n${checkFnMatch[0]}\nreturn checkAdminActionPermission_;`)();

  assert.equal(evalPermGuard('verifyFeePayment', 'superadmin', '').allowed, true);
  assert.equal(evalPermGuard('verifyFeePayment', 'admin', 'ALL').allowed, true);
  assert.equal(evalPermGuard('verifyFeePayment', 'admin', 'fees').allowed, true);
  assert.equal(evalPermGuard('verifyFeePayment', 'admin', 'books').allowed, false);
  assert.equal(evalPermGuard('saveScheduledLiveTests', 'admin', 'outline-replies,feedback-admin').allowed, false);
  assert.equal(evalPermGuard('saveSharedQuickReplies', 'admin', 'outline-replies').allowed, true);
  assert.equal(evalPermGuard('saveSharedQuickReplies', 'admin', 'books').allowed, false);
  assert.equal(evalPermGuard('getAdminData', 'admin', 'books').allowed, true);
  assert.equal(evalPermGuard('verifyFeePayment', 'user', 'fees').allowed, false);

  // 3. Quota buffer helper rejects below 15 reserve emails
  const quotaFnMatch = codeGs.match(/function reserveEmailQuotaBuffer_[\s\S]*?\n\}/);
  assert.ok(quotaFnMatch, 'reserveEmailQuotaBuffer_ must exist in Code.gs');
  const testQuota = (rem: number) =>
    new Function('MailApp', `${quotaFnMatch[0]}\nreturn reserveEmailQuotaBuffer_(15);`)({
      getRemainingDailyQuota: () => rem,
    });
  assert.equal(testQuota(20).ok, true);
  assert.equal(testQuota(14).ok, false);

  // 4. Permissions modal defaults all admin-perm-chk unchecked and offers 6 job presets
  const permInputs = coreModals.match(/<input type="checkbox" class="admin-perm-chk"[^>]*>/g) || [];
  assert.equal(permInputs.length, 17, 'All 17 admin subtab checkboxes must be present');
  for (const inp of permInputs) {
    assert.ok(!/\bchecked\b/.test(inp), `admin-perm-chk must not default to checked: ${inp}`);
  }
  const presetBtns = coreModals.match(/class="[^"]*admin-job-preset-btn[^"]*"/g) || [];
  assert.equal(presetBtns.length, 6, 'All 6 one-click job preset buttons must exist');

  // 5. Personal My Shift widget, monthly hours summary, overdue flag, CSV export, quick replies sync, GitHub Pages check
  assert.match(adminHtml, /id="admin-my-shift-launch-btn"/);
  assert.match(coreModals, /id="staff-my-shift-modal"/);
  assert.match(adminHtml, /id="staff-shift-monthly-summary"/);
  assert.match(adminHtml, /exportStaffAttendanceCsv/);
  assert.match(adminJs, /forgot check-out\?/);
  assert.match(adminJs, /manifest\.json/);
  assert.match(rbacTs, /'getSharedQuickReplies'/);
  assert.match(rbacTs, /'saveSharedQuickReplies'/);
  assert.match(serverTs, /getSharedQuickReplies:/);
  assert.match(suiteJs, /saveSharedQuickReplies/);
  assert.doesNotMatch(codeGs, /\.appendRow\s*\(/, 'Code.gs must not contain raw .appendRow() calls');
});
