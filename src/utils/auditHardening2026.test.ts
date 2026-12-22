import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  computeEffectiveTabsForUserFromFeeConfig,
  isMemberAllowedForMaterialBatch,
  shouldTriggerAntiScreenshotCurtain,
} from './permissions.ts';
import {
  getCanonicalDisplayRole,
  isUserBatchMonitor,
  resolveMonitoredBatchesForUser,
} from './batchMonitorRole.ts';
import {
  escapeHtmlAttr,
  escapeHtmlText,
  sanitizeUrlHref,
} from './htmlSafe.ts';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const readText = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Code.gs moves verifyWhatsAppOtp to SELF_SCOPED_USER_ACTIONS and global admin actions to SUPERADMIN_ONLY_ACTIONS', () => {
  const codeGs = readText('backend/Code.gs');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');

  const extractMap = (name: string) => {
    const m = codeGs.match(new RegExp(`var ${name} = \\{([\\s\\S]*?)\\};`));
    assert.ok(m, `${name} map must exist`);
    return m[1];
  };

  const pubMap = extractMap('PUBLIC_OR_AUTH_ACTIONS');
  const superMap = extractMap('SUPERADMIN_ONLY_ACTIONS');
  const selfMap = extractMap('SELF_SCOPED_USER_ACTIONS');

  assert.ok(!pubMap.includes("'verifyWhatsAppOtp'"), 'verifyWhatsAppOtp must not be in PUBLIC_OR_AUTH_ACTIONS');
  assert.ok(selfMap.includes("'verifyWhatsAppOtp'"), 'verifyWhatsAppOtp must be in SELF_SCOPED_USER_ACTIONS');

  for (const act of [
    'updateUserRoleStatus',
    'purgeExpiredMaterials',
    'saveEvaluationRules',
    'saveBookCoupons',
    'saveBookBundleEmiConfig',
    'manageSubtab',
    'testAlertWebhook',
  ]) {
    assert.ok(superMap.includes(`'${act}'`), `${act} must be in SUPERADMIN_ONLY_ACTIONS`);
  }

  assert.ok(codeGs.includes('function generateSecureSixDigitOtp_()'), 'Must define stronger OTP helper');
  assert.ok(!/var (signupOtpCode|loginVerifyOtp|generatedOtp|waOtpCode|otp) = String\(Math\.floor/.test(codeGs), 'Must not use bare Math.random() for OTP generation');
  assert.ok(codeGs.includes("ADMIN_POWER_SUITE_STATE_V1_' + suiteUid"), 'Admin suite prefs must be scoped per user ID');
  assert.ok(codeGs.includes("st === 'APPROVED' || st === 'SHIPPED' || st === 'DELIVERED'"), 'Book reviews must require approved/fulfilled order');
  assert.ok(codeGs.includes('duplicateRef: true'), 'Paid book orders must deduplicate payment references/UTRs');
});

test('server.ts hardens media proxy, watermark PDF auth/ownership, and proctoring batch derivation', () => {
  const serverTs = readText('server.ts');
  assert.ok(!serverTs.includes("secFetchSite === 'same-site'"), 'Must not trust same-site Sec-Fetch-Site header');
  assert.ok(serverTs.includes('parseSignedPortalSid'), 'Session cookie must carry signed user metadata');
  assert.ok(serverTs.includes('resolveWatermarkCaller'), 'Watermark routes must resolve verified caller');
  assert.ok(serverTs.includes('apiWatermarkLimiter'), 'POST /api/watermark-pdf must use stricter rate limiter');
  assert.ok(serverTs.includes('batch: sanitizeShortText(sessionCheck.batch'), 'Proctoring heartbeat must derive batch from verified session');
  assert.ok(serverTs.includes("sessionCheck.role === 'admin' && !isBatchAllowedByServerPerms(sessionCheck.adminPermissions, targetBatch)"), 'Reminder dispatch must enforce restricted-admin batch check');
});

test('permissions.ts handles multi-plan batches, renamed member plans, fail-closed scopes, and non-exam screenshots', () => {
  // Restricted member scopes must fail closed when batchCreatedAtMap or joinDate is missing
  assert.equal(
    isMemberAllowedForMaterialBatch(
      { role: 'member', batch: 'RP-Trail', memberAccessScope: 'ALL_EXISTING_ONLY' },
      'SSC-Paid-Batch',
      null,
    ),
    false,
  );
  assert.equal(
    isMemberAllowedForMaterialBatch(
      { role: 'member', batch: 'RP-Trail', memberAccessScope: 'CURRENT_AND_UPCOMING' },
      'SSC-Future-Batch',
      {},
    ),
    false,
  );

  // Screenshot shortcuts on non-exam views (dashboard, profile) must not blind user
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 'PrintScreen',
      keyCode: 44,
      userRole: 'user',
      activeView: 'dashboard',
    }).triggerCurtain,
    false,
  );
  // Protected exam views still trigger DRM curtain
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({
      key: 'PrintScreen',
      keyCode: 44,
      userRole: 'user',
      activeView: 'cbttest',
    }).triggerCurtain,
    true,
  );

  // Multi-plan batch matches user's selected plan name instead of always plansArr[0]
  const effective = computeEffectiveTabsForUserFromFeeConfig(
    {
      role: 'user',
      batch: 'SSC-Steno',
      batchPlan: 'Full Combo',
      studentTabPermissions: 'ALL',
    },
    {
      batchPlans: {
        'SSC-Steno': [
          { name: 'Audio Only', allowedModules: ['audio'] },
          { name: 'Full Combo', allowedModules: ['audio', 'typingtest', 'pdf'] },
        ],
      },
    },
  );
  const effectiveStr = String(effective ?? '');
  assert.ok(effectiveStr.includes('typingtest') && effectiveStr.includes('pdf'), 'Must match user selected batchPlan');
});

test('Auth UI & mobile polish: watermark hidden when logged out, mobile banner wraps, clean placeholder, bun.lock removed', () => {
  const examsCss = readText('src/styles/exams.css');
  const componentsCss = readText('src/styles/components.css');
  const authHtml = readText('src/templates/views/auth.html');
  assert.ok(examsCss.includes('body:not(.rp-authenticated) #global-watermark-layer'), 'Guest watermark must be hidden on auth page');
  assert.ok(componentsCss.includes('@media (max-width: 640px)') && componentsCss.includes('.banner-marquee-container'), 'Mobile banner must wrap cleanly');
  assert.ok(authHtml.includes('Create Password (Min 8 chars)'), 'Mobile password placeholder must be concise');
  assert.equal(fs.existsSync(path.join(rootDir, 'bun.lock')), false, 'Unused bun.lock must be removed');
});

test('Round-2 multi-role audit: anti-enumeration, monitor PII stripping, Member chat & reminder entitlements, and mobile touch targets', () => {
  const codeGs = readText('backend/Code.gs');
  const serverTs = readText('server.ts');
  const polishCss = readText('src/styles/theme-polish.css');

  // Neutral responses on public OTP & forgot-password flows (no account enumeration)
  assert.ok(!codeGs.includes("'Matching record not found for provided Email and 10-digit Mobile combination.'"));
  assert.ok(!codeGs.includes("'User account not found for WhatsApp OTP.'"));
  assert.ok(!codeGs.includes("'User account not found for MFA verification.'"));
  assert.ok(codeGs.includes('If an account matches those details, a 6-digit verification OTP has been dispatched.'));

  // Monitor PII sanitization on dashboard & batch group messages
  assert.ok(codeGs.includes('function sanitizeBatchMonitorsForCaller_('));
  assert.ok(codeGs.includes('sanitizeBatchMonitorsForCaller_(batchMonitors, isStaffCaller, callerBatchesForMonLower'));
  assert.ok(codeGs.includes('var safeBatchMonitors = sanitizeBatchMonitorsForCaller_(batchMonitors, isVerifiedStaff, msgCallerBatchesLower'));

  // Member entitled batches included in batch chat & live-test reminders
  assert.ok(codeGs.includes('var matCtxMsg = resolveCallerContextForMaterials_({ _verifiedUserId: reqUserId, _verifiedRole: verifiedRole });'));
  assert.ok(codeGs.includes('isMemberAllAccess: isMemberActiveSess'));
  assert.ok(serverTs.includes('const isAllAccessMember = Boolean(sessionCheck.isMemberAllAccess);'));
  assert.ok(serverTs.includes('if (otherRec && otherRec.isStaffOrMonitor) otherRec.overallTopWords = undefined;'));

  // Real mobile theme toggle ID & primary button touch targets
  assert.ok(polishCss.includes('#nav-public-theme-toggle-btn'));
  assert.ok(!polishCss.includes('\n  #theme-toggle-btn {'));
  assert.ok(polishCss.includes('#btn-login-submit'));
});

test('Round-3: first-class Batch Monitor role helper, htmlSafe, CSP without unsafe-eval, HttpOnly token cookie bridge, and persistent reminders', () => {
  const serverTs = readText('server.ts');
  const codeGs = readText('backend/Code.gs');
  const apiCore = readText('src/features/apiAndCore.js');
  const pdfWm = readText('src/utils/pdfWatermark.ts');
  const mediaJs = readText('src/features/mediaAndDictation.js');

  // Batch Monitor canonical helper
  const map = { 'SSC-2026': [{ userId: 'U1', email: 'mon@example.com' }], 'RP-Trial': ['U2'] };
  assert.deepEqual(resolveMonitoredBatchesForUser({ userId: 'U1' }, map), ['SSC-2026']);
  assert.deepEqual(resolveMonitoredBatchesForUser({ userId: 'U2' }, map), ['RP-Trail']);
  assert.equal(isUserBatchMonitor({ userId: 'U1' }, map, 'SSC-2026'), true);
  assert.equal(isUserBatchMonitor({ userId: 'U1' }, map, 'Other-Batch'), false);
  assert.equal(getCanonicalDisplayRole({ userId: 'U1', role: 'user' }, map), 'monitor');
  assert.equal(getCanonicalDisplayRole({ userId: 'U3', role: 'member', isMemberAllAccess: true }, map), 'member');
  assert.equal(getCanonicalDisplayRole({ userId: 'U4', role: 'admin' }, map), 'admin');

  // htmlSafe helpers
  assert.equal(escapeHtmlText('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
  assert.equal(escapeHtmlAttr('" onclick="alert(1)'), '&quot; onclick=&quot;alert(1)');
  assert.equal(sanitizeUrlHref('javascript:alert(1)'), '');
  assert.equal(sanitizeUrlHref('data:image/svg+xml,<svg onload=alert(1)>', true), '');
  assert.equal(sanitizeUrlHref('https://example.com/a.pdf'), 'https://example.com/a.pdf');

  // Server CSP, encrypted HttpOnly token cookie, and persistent reminders
  assert.ok(!serverTs.includes("'unsafe-eval'"), 'CSP must not include unsafe-eval');
  assert.ok(serverTs.includes('worker-src') && serverTs.includes('https://cdn.jsdelivr.net'), 'worker-src must include jsDelivr PDF fallback mirror');
  assert.ok(serverTs.includes('rp_portal_tok') && serverTs.includes('aes-256-gcm'), 'Server must support encrypted HttpOnly token cookie');
  assert.ok(serverTs.includes('persistLiveTestReminders') && serverTs.includes('live-test-reminders.json'), 'Reminders must persist across restarts');
  assert.ok(pdfWm.includes('isEvalSupported: false') && mediaJs.includes('isEvalSupported: false'), 'PDF.js must disable eval');

  // Backend & frontend sync of canonical Batch Monitor metadata
  assert.ok(codeGs.includes('isBatchMonitor: sessMonitoredBatches.length > 0'));
  assert.ok(codeGs.includes('monitoredBatches: Object.keys(callerMonitorBatchesMap || {})'));
  assert.ok(apiCore.includes('portalState.currentUser.monitoredBatches ='));
});


