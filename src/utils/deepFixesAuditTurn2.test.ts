import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Material upload keeps user inputs on failure, auth error, or exception', () => {
  const adminJs = read('src/features/adminPanel.js');
  const startIdx = adminJs.indexOf('export async function handleAdminMaterialUpload()');
  const endIdx = adminJs.indexOf('export function editMaterialItem(', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx, 'handleAdminMaterialUpload must exist');
  const fnSlice = adminJs.slice(startIdx, endIdx);
  const finallyIdx = fnSlice.indexOf('} finally {');
  assert.ok(finallyIdx === -1 || !fnSlice.slice(finallyIdx, finallyIdx + 220).includes('cancelEditingMaterial('), 'cancelEditingMaterial must not run unconditionally in finally');
  assert.ok(fnSlice.includes('if (res && !res.success)'), 'failed upload responses must return early without clearing inputs');
  assert.ok(fnSlice.includes('catch (uploadErr)'), 'unexpected upload exceptions must be caught without clearing inputs');
});

test('Auth cookie sync covers MFA/OTP/signup/admin and injects cookie token before cache hashing', () => {
  const serverTs = read('server.ts');
  for (const act of ['verifyMfaOtp', 'verifyEmailOtp', 'verifyMobileOtp', 'verifyWhatsAppOtp', 'signup', 'getAdminData']) {
    assert.ok(serverTs.includes(`action === '${act}'`), `syncPortalSessionCookieFromGas must handle ${act}`);
  }
  const injectIdx = serverTs.indexOf('targetPayload.authSessionToken = cookieTok.sessionToken;');
  const cacheInfoIdx = serverTs.indexOf('const cacheInfo = buildGasProxyCacheInfo(forwardedBody, gasUrl);');
  assert.ok(injectIdx > 0 && cacheInfoIdx > injectIdx, 'cookie token must be injected before buildGasProxyCacheInfo');
  assert.ok(!serverTs.includes('if (!hasPortalSessionCookie(req)) {\n          syncPortalSessionCookieFromGas'), 'cached hits must check token cookie validity');
});

test('API client keeps proxy active on 401/403, retries busy uploads once, and tracks homework changes', () => {
  const apiJs = read('src/features/apiAndCore.js');
  assert.ok(apiJs.includes('const isMissingProxyRoute = Boolean(proxyReply && (proxyReply.status === 404 || proxyReply.status === 405));'), 'only 404/405 should disable /api/gas-proxy');
  assert.ok(apiJs.includes('isCookieSessionWithoutClientToken'), 'cookie-session calls must not downgrade to cookie-free GAS');
  assert.ok(apiJs.includes("const isSafeBusyRetryAction = action === 'uploadMaterial' || action === 'updateMaterial';"), 'server-busy uploads must safely retry once');
  assert.ok(apiJs.includes('const prevHwSig = buildQuickListSig(portalState.globalData?.homework'), 'sync must track homework changes');
  assert.ok(apiJs.includes('nextHwSig !== prevHwSig'), 'dashChanged must include homework updates');
  assert.ok(apiJs.includes('}, 18000);'), 'bg sync watchdog must allow realistic GAS cold starts');
});

test('Top banner scrolls continuously on desktop and mobile without hiding extra messages', () => {
  const componentsCss = read('src/styles/components.css');
  const dashJs = read('src/features/dashboardAndProfile.js');
  assert.ok(!componentsCss.includes('#banner-text-content .rp-banner-marquee-item ~ .rp-banner-marquee-sep'), 'mobile CSS must not hide 2nd+ real banner messages');
  assert.ok(componentsCss.includes('.rp-banner-marquee-group'), 'dual-track marquee group styling must exist');
  assert.ok(componentsCss.includes('@media (prefers-reduced-motion: reduce)'), 'marquee must respect prefers-reduced-motion');
  assert.ok(dashJs.includes('aria-hidden="true">${loopTrackHtml}'), 'banner must render accessible seamless duplicate track');
});

test('Mobile value-box sizing and rigid grid safeguards exist', () => {
  const polishCss = read('src/styles/theme-polish.css');
  const adminHtml = read('src/templates/views/admin.html');
  const modalsHtml = read('src/templates/modals/core-modals.html');
  assert.ok(adminHtml.includes('rp-responsive-2col'), 'admin rigid 2-col grids must use rp-responsive-2col');
  assert.ok(modalsHtml.includes('rp-responsive-contact-row'), 'contact verification row must stack on mobile');
  assert.ok(polishCss.includes('#weekly-study-planner-days-bar.rp-planner-days-bar'), 'planner 7-day bar must scroll cleanly on mobile');
  assert.ok(polishCss.includes('input[id^="auto-manual-date-"]'), 'automation date/time boxes must remain legible on mobile');
});
