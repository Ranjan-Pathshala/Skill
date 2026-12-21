import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const readWorkspaceFile = (relPath: string): string =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function extractGasFunction(codeGs: string, fnSignatureStart: string, nextFnMarker = '\nfunction '): string {
  const start = codeGs.indexOf(fnSignatureStart);
  assert.ok(start > -1, `Expected to find ${fnSignatureStart} in backend/Code.gs`);
  const end = codeGs.indexOf(nextFnMarker, start + fnSignatureStart.length);
  return codeGs.slice(start, end > start ? end : codeGs.length);
}

test('Student self-service, profile, OTP cooldown, session rotation & test integrity protections', () => {
  const codeGs = readWorkspaceFile('backend/Code.gs');
  const dashJs = readWorkspaceFile('src/features/dashboardAndProfile.js');
  const authJs = readWorkspaceFile('src/features/authAndNavigation.js');

  // 1. Profile update validates uniqueness, enforces 45s OTP cooldown, password rules, allowlisted prefs & clears mustChangePassword
  const profileBody = extractGasFunction(codeGs, 'function handleUpdateProfile(payload)');
  assert.ok(profileBody.includes("OTP_COOLDOWN_PROFILE_"), 'handleUpdateProfile must rate-limit OTP dispatches');
  assert.ok(profileBody.includes('isValidPassword'), 'handleUpdateProfile must validate newPassword strength via isValidPassword');
  assert.ok(profileBody.includes("'allowedPortalTabs'") && profileBody.includes("'mustChangePassword'"), 'handleUpdateProfile must block protected preference keys from self-escalation');
  assert.ok(profileBody.includes('mustChangePassword = false'), 'handleUpdateProfile must clear mustChangePassword upon password update');
  assert.ok(profileBody.includes('sessionToken') && profileBody.includes("SessionToken"), 'handleUpdateProfile must rotate sessionToken on security-sensitive updates');

  // Frontend profile OTP confirm updates verified flags and rotated token truthfully
  const confirmStart = dashJs.indexOf('export async function confirmProfileUpdateWithOtp()');
  const confirmBody = dashJs.slice(confirmStart, dashJs.indexOf('\nexport ', confirmStart + 30));
  assert.ok(confirmBody.includes('emailVerified') && confirmBody.includes('mobileVerified'), 'confirmProfileUpdateWithOtp must sync truthful verification flags from server response');
  assert.ok(confirmBody.includes('sessionToken'), 'confirmProfileUpdateWithOtp must persist rotated sessionToken into portalState');

  // Frontend login stores mustChangePassword for CSV-onboarded users
  const loginStart = authJs.indexOf('export function completePortalLoginSuccess(');
  const loginBody = authJs.slice(loginStart, authJs.indexOf('\nexport ', loginStart + 30));
  assert.ok(loginBody.includes('mustChangePassword'), 'completePortalLoginSuccess must track mustChangePassword state');

  // 2. Test submission server-side 1-attempt free trial lock & speed clamping (<= 220 WPM / ELAPSED_IMPOSSIBLE)
  const testHistBody = extractGasFunction(codeGs, 'function handleSaveTestHistory(payload)');
  assert.ok(testHistBody.includes('ELAPSED_IMPOSSIBLE'), 'handleSaveTestHistory must flag elapsed-impossible submissions');
  assert.ok(testHistBody.includes('220') && testHistBody.includes('METRICS_CLAMPED'), 'handleSaveTestHistory must clamp unrealistic WPM > 220');
  assert.ok(testHistBody.includes("rp-trail") || testHistBody.includes("RP-Trail"), 'handleSaveTestHistory must enforce pure RP-Trail single-attempt limits');

  // 3. Student batch poll voting, cloud state allowlist, book stock decrement
  const pollBody = extractGasFunction(codeGs, 'function handleVoteBatchPoll(payload)');
  assert.ok(pollBody.includes('pollBatch') || pollBody.includes('isUserAssignedBatch'), 'handleVoteBatchPoll must scope voting & poll reads by batch');

  const cloudBody = extractGasFunction(codeGs, 'function handleSyncUserCloudState(payload)');
  assert.ok(cloudBody.includes('allowedKeys') || cloudBody.includes('ALLOWED_'), 'handleSyncUserCloudState must allowlist cloud state keys');

  const orderBody = extractGasFunction(codeGs, 'function handleSubmitBookOrder(payload)');
  assert.ok(orderBody.includes('StockQty'), 'handleSubmitBookOrder must decrement StockQty on zero-rupee approved physical/combo orders');
});

test('Batch Monitor isolation, case-insensitive lookup, authoritative client sync & shorthand security', () => {
  const codeGs = readWorkspaceFile('backend/Code.gs');
  const adminJs = readWorkspaceFile('src/features/adminPanel.js');

  // 1. Client does not merge stale localStorage monitors back over server batchMonitorsMap
  const getMapStart = adminJs.indexOf('export function getBatchMonitorsMap()');
  const getMapBody = adminJs.slice(getMapStart, adminJs.indexOf('\nexport ', getMapStart + 25));
  assert.ok(
    !getMapBody.includes('mergeBatchMonitorsMaps(safeParseJson(localStorage'),
    'getBatchMonitorsMap must trust authoritative server batchMonitorsMap instead of resurrecting deleted monitors from localStorage'
  );

  // 2. Runtime test of findBatchMonitorsCaseInsensitive_ & resolveCallerAdminScopeFromPayload_
  const fnNormalize = extractGasFunction(codeGs, 'function normalizeBatchMonitorsEntry(');
  const fnFindCase = extractGasFunction(codeGs, 'function findBatchMonitorsCaseInsensitive_(');
  const runFind = new Function(`
    var MAX_BATCH_MONITORS_PER_BATCH = 3;
    ${fnNormalize}
    ${fnFindCase}
    return findBatchMonitorsCaseInsensitive_;
  `)();
  const found = runFind({ 'batch_ssc_2026': [{ userId: 'USR_M1', name: 'Monitor One' }] }, 'Batch_SSC_2026');
  assert.equal(found.length, 1);
  assert.equal(found[0].userId, 'USR_M1');

  // 3. Outline requests strictly scoped by monitor batches & SSRF/staff checks on resolution
  const getOutlinesBody = extractGasFunction(codeGs, 'function handleGetOutlineRequests(payload)');
  assert.ok(getOutlinesBody.includes('monitoredBatchesLower'), 'handleGetOutlineRequests must filter requests to monitored batches');

  const resolveOutlinesBody = extractGasFunction(codeGs, 'function handleResolveOutlineRequest(payload)');
  assert.ok(resolveOutlinesBody.includes('isSafeExternalFetchUrl'), 'handleResolveOutlineRequest must validate outlineImageUrl against SSRF');
  assert.ok(resolveOutlinesBody.includes('isStaff'), 'handleResolveOutlineRequest must restrict MATERIALS library publishing strictly to staff');

  // 4. Group messages & Shorthand pads protect admin/directive content from monitor deletion and filter annotations
  const delMsgBody = extractGasFunction(codeGs, 'function handleDeleteBatchGroupMessage(payload)');
  assert.ok(delMsgBody.includes('directive') && delMsgBody.includes('superadmin'), 'handleDeleteBatchGroupMessage must block non-staff monitors from deleting admin/directive posts');

  const delPadBody = extractGasFunction(codeGs, 'function handleDeleteShorthandPad(payload)');
  assert.ok(delPadBody.includes("'reviewstatus'") || delPadBody.includes("'reviewerrole'"), 'handleDeleteShorthandPad must block monitors from deleting admin-reviewed pads');

  const getAnnotBody = extractGasFunction(codeGs, 'function handleGetShorthandPadAnnotations(payload)');
  assert.ok(getAnnotBody.includes('filteredMap'), 'handleGetShorthandPadAnnotations must return scoped filteredMap rather than unfiltered global map');

  const appointBody = extractGasFunction(codeGs, 'function handleAppointBatchMonitor(payload)');
  assert.ok(appointBody.includes('resolveCallerAdminScopeFromPayload_') && appointBody.includes('USERS'), 'handleAppointBatchMonitor must validate restricted admin scope and active target user existence');
});

test('Restricted Admin scope enforcement, secret stripping & runtime permission checks', () => {
  const codeGs = readWorkspaceFile('backend/Code.gs');

  // 1. Runtime execution check on getRestrictedAdminBatchScopeServer_ & isBatchAllowedForRestrictedAdminServer_
  const fnScope = extractGasFunction(codeGs, 'function getRestrictedAdminBatchScopeServer_(');
  const fnAllow = extractGasFunction(codeGs, 'function isBatchAllowedForRestrictedAdminServer_(');
  const { getRestrictedAdminBatchScopeServer_, isBatchAllowedForRestrictedAdminServer_ } = new Function(`
    function normalizePortalRole(r) { return String(r || 'user').toLowerCase().trim(); }
    ${fnScope}
    ${fnAllow}
    return { getRestrictedAdminBatchScopeServer_, isBatchAllowedForRestrictedAdminServer_ };
  `)();

  const restrictedAdmin = {
    Role: 'admin',
    AdminPermissions: 'TABS=users,analytics;MAT_BATCHES=Alpha_2026;MAT_BLOCKED=Secret_2026',
  };
  const scope = getRestrictedAdminBatchScopeServer_(restrictedAdmin);
  assert.equal(scope.isRestricted, true);
  assert.equal(isBatchAllowedForRestrictedAdminServer_(scope, 'Alpha_2026'), true);
  assert.equal(isBatchAllowedForRestrictedAdminServer_(scope, 'Beta_2026'), false);
  assert.equal(isBatchAllowedForRestrictedAdminServer_(scope, 'Secret_2026'), false);

  // 2. handleVerifyFeePayment must pass (verifyAdminScope, rec.Batch) in exact parameter order
  const verifyFeeBody = extractGasFunction(codeGs, 'function handleVerifyFeePayment(payload)');
  assert.ok(
    verifyFeeBody.includes('isBatchAllowedForRestrictedAdminServer_(verifyAdminScope, rec.Batch)'),
    'handleVerifyFeePayment must call isBatchAllowedForRestrictedAdminServer_(verifyAdminScope, rec.Batch)'
  );
  assert.ok(
    verifyFeeBody.includes('resolveCallerAdminScopeFromPayload_(payload)'),
    'handleVerifyFeePayment must resolve admin scope from payload'
  );

  // 3. handleGetAdminData strips Telegram botToken and scopes data for restricted admins
  const adminDataBody = extractGasFunction(codeGs, 'function handleGetAdminData(payload)');
  assert.ok(adminDataBody.includes('hasBotToken'), 'handleGetAdminData must redact telegramConfig.botToken behind hasBotToken flag for non-superadmin');
  assert.ok(adminDataBody.includes('callerAdminScope.isRestricted'), 'handleGetAdminData must filter datasets when callerAdminScope.isRestricted');

  // 4. Restricted admin guards across materials, enrollments, bulk actions & diffs
  const delMatBody = extractGasFunction(codeGs, 'function handleDeleteMaterial(payload)');
  const updMatBody = extractGasFunction(codeGs, 'function handleUpdateMaterial(payload)');
  const applyValBody = extractGasFunction(codeGs, 'function handleApplyEnrollmentValidity(payload)');
  const auditDiffsBody = extractGasFunction(codeGs, 'function handleGetGranularAuditDiffs(payload)');

  assert.ok(delMatBody.includes('superadmin_only') && delMatBody.includes('checkServerAdminUploadScope'), 'handleDeleteMaterial must block superadmin_only assets and enforce upload scope');
  assert.ok(updMatBody.includes('checkServerAdminUploadScope'), 'handleUpdateMaterial must enforce upload scope on existing material');
  assert.ok(applyValBody.includes('ALL_STUDENTS') && applyValBody.includes('isBatchAllowedForRestrictedAdminServer_'), 'handleApplyEnrollmentValidity must restrict bulk ALL_STUDENTS and out-of-scope batches');
  assert.ok(auditDiffsBody.includes('superadmin'), 'handleGetGranularAuditDiffs must filter superadmin & system setting diffs from non-superadmin callers');
});

test('Superadmin RBAC routing, signup hardening, onboarding UUID passwords, leaderboard & server.ts protections', () => {
  const codeGs = readWorkspaceFile('backend/Code.gs');
  const serverTs = readWorkspaceFile('server.ts');

  // 1. handleSignup never grants Superadmin just because USERS sheet is empty, while keeping primary Superadmin fallback
  const signupBody = extractGasFunction(codeGs, 'function handleSignup(payload)');
  assert.ok(!signupBody.includes('users.length === 0 || isPrimarySuperadminEmail'), 'handleSignup must never promote arbitrary user to superadmin when USERS is empty');
  assert.ok(codeGs.includes('2003aranjan@gmail.com'), 'Primary Superadmin email fallback must remain intact');

  // 2. updateStudentTabPermissions routed properly through RBAC & dispatchPortalAction
  assert.ok(codeGs.includes("'updateStudentTabPermissions': true"), 'updateStudentTabPermissions must be registered in WRITE_ACTIONS/SUPERADMIN_ONLY_ACTIONS');

  // 3. CSV bulk onboarding generates high-entropy UUID temporary passwords
  const csvOnboardBody = extractGasFunction(codeGs, 'function handleBulkOnboardStudentsCsv(payload)');
  assert.ok(csvOnboardBody.includes('Utilities.getUuid()'), 'handleBulkOnboardStudentsCsv must generate UUID temp passwords rather than predictable ones');

  // 4. Leaderboard excludes integrity-flagged entries and detects superadmin cleanly
  const lbBody = extractGasFunction(codeGs, 'function handleGetBatchLeaderboard(payload)');
  assert.ok(lbBody.includes("callerRole === 'superadmin'") && lbBody.includes('ELAPSED_IMPOSSIBLE'), 'handleGetBatchLeaderboard must recognize superadmin and filter integrity-flagged submissions');

  // 5. Server.ts runtime check of isBatchAllowedByServerPerms + endpoint hardening checks
  const helperStart = serverTs.indexOf('const isBatchAllowedByServerPerms =');
  const helperEnd = serverTs.indexOf('const verifySessionWithGas =', helperStart);
  assert.ok(helperStart > -1 && helperEnd > helperStart, 'isBatchAllowedByServerPerms must exist in server.ts');
  const cleanJsFn = serverTs
    .slice(helperStart, helperEnd)
    .replace(/:\s*string(\[\])?(\s*\|\s*'ALL')?/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/const isBatchAllowedByServerPerms =/, 'return');
  const isBatchAllowedByServerPerms = new Function(cleanJsFn)();

  assert.equal(isBatchAllowedByServerPerms('MAT_BATCHES=SSC_Steno;MAT_BLOCKED=VIP_Batch', 'SSC_Steno'), true);
  assert.equal(isBatchAllowedByServerPerms('MAT_BATCHES=SSC_Steno;MAT_BLOCKED=VIP_Batch', 'VIP_Batch'), false);
  assert.equal(isBatchAllowedByServerPerms('MAT_BATCHES=SSC_Steno', 'Other_Batch'), false);

  assert.ok(serverTs.includes('Math.max(prev?.tabSwitches ?? 0, incomingSwitches)'), 'Proctoring heartbeat must keep tabSwitches monotonically non-decreasing');
  assert.ok(serverTs.includes("if (!isVerifiedAdmin) {\n        res.status(403)"), 'POST /api/live-test-reminders must reject non-admin callers with HTTP 403');
  assert.ok(!serverTs.includes('body.isStaffOrMonitor === true'), 'POST /api/weekly-error-trend must never trust client-supplied isStaffOrMonitor flag');
});
