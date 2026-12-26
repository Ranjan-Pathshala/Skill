import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Staff 2FA is enforced end-to-end across GAS, Express cookie sync, and Login UI (including Superadmin)', () => {
  const codeGs = read('backend/Code.gs');
  const loginStart = codeGs.indexOf('function handleLogin(payload, isInternalTrustedCall)');
  assert.ok(loginStart > 0, 'handleLogin must exist');
  const loginFn = codeGs.slice(loginStart, loginStart + 18000);
  assert.ok(
    loginFn.includes("sessionToken: staffNeeds2faNow ? '' : sessionToken"),
    'handleLogin must withhold sessionToken until Staff 2FA OTP is verified'
  );

  const verifyStart = codeGs.indexOf('function handleVerifyMfaOtp(payload)');
  const verifyFn = codeGs.slice(verifyStart, verifyStart + 11500);
  assert.ok(
    verifyFn.includes('timingSafeEqualStr_(String(cachedOtp).trim(), code)'),
    'handleVerifyMfaOtp must compare email OTP in constant time'
  );
  assert.ok(
    verifyFn.includes('timingSafeEqualStr_(String(cachedMobileOtp).trim(), mobileOtpCode)'),
    'handleVerifyMfaOtp must compare mobile OTP in constant time'
  );

  const serverTs = read('server.ts');
  assert.ok(
    serverTs.includes('if (resObj?.staff2faRequired === true) {'),
    'server.ts must not mint HttpOnly session cookies before Staff 2FA completes'
  );

  const authJs = read('src/features/authAndNavigation.js');
  assert.ok(
    authJs.includes('const staff2faRequired = Boolean(res.staff2faRequired === true);'),
    'handleLoginSubmit must explicitly inspect res.staff2faRequired'
  );
  assert.ok(
    authJs.includes("verificationReason: staff2faRequired ? 'STAFF_2FA' : 'LOGIN_DUAL_VERIFY'"),
    'handleLoginSubmit must route staff2faRequired logins into STAFF_2FA mode'
  );
  assert.ok(
    authJs.includes('!isSignup && !isStaff2fa && stateObj.pendingUser'),
    'openMfaVerificationScreen must hide Skip/Continue button during STAFF_2FA'
  );
});

test('Dashboard onboarding checklist scopes test history strictly to the current user', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const start = dashJs.indexOf('export function renderDashboardOnboardingChecklist()');
  const fnBody = dashJs.slice(start, start + 2600);
  assert.ok(fnBody.includes('curUidLow'), 'renderDashboardOnboardingChecklist must filter history by current userId');
  assert.ok(fnBody.includes('hUid === curUidLow'), 'renderDashboardOnboardingChecklist must not count other students leaderboard entries');
});

test('handleGetAdminData preserves fast-tail reads for ACTIVITY_LOGS and TEST_HISTORY and skips unused batch-chat sheets', () => {
  const codeGs = read('backend/Code.gs');
  const start = codeGs.indexOf('function handleGetAdminData(payload)');
  const end = codeGs.indexOf('\nfunction ', start + 1);
  const fnBody = codeGs.slice(start, end > start ? end : start + 20000);

  assert.ok(fnBody.includes('var earlyUseFastLogsTail = !earlyHasDateBounds && earlyLogsStart === 0;'));
  assert.ok(fnBody.includes('var earlyUseFastHistoryTail = !earlyHasDateBounds && earlyHistoryStart === 0;'));
  assert.ok(fnBody.includes("if (!earlyUseFastLogsTail) adminPreloadSheets.push('ACTIVITY_LOGS');"));
  assert.ok(fnBody.includes("if (!earlyUseFastHistoryTail) adminPreloadSheets.push('TEST_HISTORY');"));
  assert.ok(fnBody.includes("adminPreloadSheets.push('DAILY_GOALS');"));

  const preloadStart = fnBody.indexOf('var adminPreloadSheets = [');
  const preloadEnd = fnBody.indexOf('];', preloadStart);
  const staticPreload = fnBody.slice(preloadStart, preloadEnd);
  for (const unused of [
    'ACTIVITY_LOGS',
    'TEST_HISTORY',
    'DAILY_GOALS',
    'BATCH_MESSAGES',
    'BATCH_MESSAGE_REPLIES',
    'BATCH_POLL_OPTIONS',
    'BATCH_POLL_VOTES',
  ]) {
    assert.ok(
      !staticPreload.includes(`'${unused}'`),
      `handleGetAdminData static preload list must exclude ${unused}`
    );
  }
});

test('Admin panel surfaces inline error/retry banner on failed syncs and guards overlapping requests', () => {
  const adminHtml = read('src/templates/views/admin.html');
  assert.ok(adminHtml.includes('id="admin-data-error-banner"'), 'admin.html must include #admin-data-error-banner');
  assert.ok(adminHtml.includes('Retry Sync'), 'admin error banner must expose Retry Sync button');

  const adminJs = read('src/features/adminPanel.js');
  assert.ok(adminJs.includes('function setAdminDataErrorBanner('));
  assert.ok(adminJs.includes('if (_inFlightAdminDataPromise === thisPromise)'));
  assert.ok(adminJs.includes('setAdminDataErrorBanner(true, errMsg);'));
});

test('Low-data login and background sync avoid stacking concurrent heavy requests on slow connections', () => {
  const authJs = read('src/features/authAndNavigation.js');
  assert.ok(authJs.includes('_isSlowLoginConn'), 'completePortalLoginSuccess must detect slow/save-data connections');
  assert.ok(authJs.includes('if (_inFlightDashboardSyncPromise) {'), 'completePortalLoginSuccess must wait for active dashboard sync before firing background prewarms');

  const apiJs = read('src/features/apiAndCore.js');
  assert.ok(apiJs.includes('!(isTimedOut && isLowData)'), 'syncPortalDataInBackground must not immediately retry after timeout on low-data connections');
});
