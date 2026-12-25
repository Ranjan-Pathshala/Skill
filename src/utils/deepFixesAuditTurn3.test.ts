import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

test('Mobile CSS keeps normal input text sizes instead of forcing blanket 14px/38px or 16px OTP overrides', () => {
  const polishCss = read('src/styles/theme-polish.css');
  const startIdx = polishCss.indexOf('MOBILE & TABLET VALUE-BOX SIZING & OVERFLOW SAFEGUARDS');
  assert.ok(startIdx > 0, 'mobile sizing section must exist');
  const slice = polishCss.slice(startIdx);
  assert.ok(!slice.includes('min-height: 38px !important;'), 'must not force 38px height on all mobile form controls');
  assert.ok(!slice.includes('font-size: 14px !important;'), 'must not force 14px font-size on all mobile form controls');
  assert.ok(!slice.includes('font-size: 16px !important;'), 'must not force 16px font-size on OTP inputs');
  assert.ok(slice.includes('input[id^="auto-manual-date-"]'), 'tiny inline automation date/time inputs must retain legible sizing');
});

test('Menu container #menu-authenticated-tabs-list always restores display:flex and resize handler is unified', () => {
  const navJs = read('src/features/authAndNavigation.js');
  const openStart = navJs.indexOf('export function openAllDeviceNavMenu()');
  const openEnd = navJs.indexOf('export function toggleAllDeviceNavMenu(', openStart);
  assert.ok(openStart > 0 && openEnd > openStart);
  const openFn = navJs.slice(openStart, openEnd);
  const flexSetIdx = openFn.indexOf("authTabsList.style.setProperty('display', 'flex', 'important')");
  const alreadyOpenIfIdx = openFn.indexOf('if (!alreadyOpen)');
  assert.ok(flexSetIdx > 0 && alreadyOpenIfIdx > flexSetIdx, 'openAllDeviceNavMenu must show #menu-authenticated-tabs-list even when alreadyOpen is true');

  const syncStart = navJs.indexOf('export function syncAuthHeaderAndMenuVisibility()');
  const syncEnd = navJs.indexOf('window.__rpSidebarResizeSyncBound', syncStart);
  assert.ok(syncStart > 0 && syncEnd > syncStart);
  const syncFn = navJs.slice(syncStart, syncEnd);
  assert.ok(syncFn.includes("authTabsList.style.setProperty('display', 'flex', 'important')"), 'syncAuthHeaderAndMenuVisibility must show #menu-authenticated-tabs-list when authenticated');
  assert.ok(syncFn.includes("admin-nav-category-divider"), 'syncAuthHeaderAndMenuVisibility must sync admin divider visibility');

  assert.ok(!navJs.includes('_rpMenuResizeRafId'), 'competing menu resize listener must be removed');
  assert.equal((navJs.match(/window\.addEventListener\('resize',\s*_scheduleSidebarSync/g) || []).length, 1, 'authAndNavigation must have exactly one unified sidebar resize listener');
  assert.ok(navJs.includes("if (widthNow === _rpLastViewportWidth && isDesktopNow === _rpLastWasDesktopWidth) return;"), 'unified resize listener must ignore vertical-only mobile keyboard resizes');
});

test('Student tab permissions ignore placeholder tokens, protect core & monitor tabs, and fail open safely', () => {
  const navJs = read('src/features/authAndNavigation.js');
  assert.ok(navJs.includes("const junkTokens = new Set(['', '-', 'null', 'undefined', 'none', '[]', '{}', 'n/a']);"), 'placeholder tokens must not trigger explicit tab lock');
  assert.ok(navJs.includes("['dashboard', 'profile', 'buy-plans'].forEach(t => allowed.add(t));"), 'core navigation tabs must remain visible');
  assert.ok(navJs.includes("['batchhub', 'attendance-matrix', 'batch-leaderboard'].forEach(t => allowed.add(t));"), 'Batch Monitor tabs must remain visible for monitors');
  assert.ok(navJs.includes('if (visibleCount < 1 && navBtns.length > 0)'), 'applyStudentPortalTabPermissions must fail open if zero tabs remain visible');
  assert.ok(navJs.includes('applyStudentPortalTabPermissions fail-safe'), 'applyStudentPortalTabPermissions must catch unexpected errors');
});

test('Guest, Monitor, Admin, and navigateTo role guards prevent leaks and empty screens', () => {
  const navJs = read('src/features/authAndNavigation.js');
  const adminJs = read('src/features/adminPanel.js');
  const dashJs = read('src/features/dashboardAndProfile.js');

  const authStart = navJs.indexOf('export function isUserAuthenticated()');
  const authFn = navJs.slice(authStart, authStart + 420);
  assert.ok(authFn.includes("roleLow === 'guest' || uidUp === 'GUEST'"), 'isUserAuthenticated must reject guest identities');

  const navStart = navJs.indexOf('export function navigateTo(');
  const navHead = navJs.slice(navStart, navStart + 1400);
  const guardIdx = navHead.indexOf('if (!isUserAuthenticated())');
  const buyPlansIdx = navHead.indexOf("if (tabName === 'buy-plans')");
  assert.ok(guardIdx > 0 && buyPlansIdx > guardIdx, 'navigateTo must block unauthenticated guests before buy-plans/planner-goals/attendance-matrix');
  assert.ok(navJs.includes("const fallbackEl = document.getElementById(isUserAuthenticated() ? 'view-dashboard' : 'view-auth');"), 'navigateTo must fall back instead of showing a blank screen');

  const renderAuthIdx = navJs.indexOf('export function renderAuthView()');
  const renderAuthHead = navJs.slice(renderAuthIdx, renderAuthIdx + 260);
  assert.ok(renderAuthHead.includes("document.body.classList.add('rp-unauthenticated')"), 'renderAuthView must mark body unauthenticated');

  assert.ok(adminJs.includes('resolveMonitoredBatchesForUser(cu, map).forEach(pushUnique);'), 'getUserMonitorBatchesList must merge monitoredBatches fallback for current user');
  assert.ok(adminJs.includes('No Admin subtabs are assigned to your account yet.'), 'Admin with 0 assigned subtabs must see a clear explanation');
  assert.ok(dashJs.includes("try { applyAdminTabPermissions(); } catch"), 'setupAuthenticatedUI must guard applyAdminTabPermissions');
  assert.ok(dashJs.includes("try { applyStudentPortalTabPermissions(); } catch"), 'setupAuthenticatedUI must guard applyStudentPortalTabPermissions');
});

test('Login & initial data loading avoid GAS lock contention and hydrate warm cache cleanly', () => {
  const navJs = read('src/features/authAndNavigation.js');
  const apiJs = read('src/features/apiAndCore.js');
  const serverTs = read('server.ts');

  const loginOkIdx = navJs.indexOf('export function completePortalLoginSuccess(');
  const loginOkEnd = navJs.indexOf('export function normalizeClientLoginIdentifier', loginOkIdx);
  const loginOkSlice = navJs.slice(loginOkIdx, loginOkEnd > loginOkIdx ? loginOkEnd : loginOkIdx + 8000);
  assert.ok(loginOkSlice.includes('hydrateFastPortalCache()'), 'completePortalLoginSuccess must hydrate matching-owner fast cache immediately');
  assert.ok(loginOkSlice.includes('!_inFlightDashboardSyncPromise && typeof window.ensureEvaluationRulesHydrated'), 'completePortalLoginSuccess must skip redundant rules fetch while dashboard sync is in flight');
  assert.ok(loginOkSlice.includes('}, 1800);'), 'completePortalLoginSuccess must defer admin prewarm past getDashboardData');
  assert.ok(navJs.includes("['login-identifier', 'login-password'].forEach"), 'login input focus must pre-warm GAS proxy');

  assert.ok(apiJs.includes('!hasRulesAlready && !_inFlightDashboardSyncPromise && typeof ensureEvaluationRulesHydrated'), 'initApp must skip redundant rules fetch when already hydrated or dashboard sync is running');
  assert.ok(serverTs.includes('getPublicStats: { ttlMs: 30000, swrMs: 600000 }'), 'getPublicStats SWR window should keep footer stats snappy');
  assert.ok(serverTs.includes('getDashboardData: { ttlMs: 90000, swrMs: 1800000 }'), 'getDashboardData SWR window should serve warm responses immediately');
  assert.ok(serverTs.includes('getMaterials: { ttlMs: 180000, swrMs: 1800000 }'), 'getMaterials SWR window should serve warm responses immediately');
});
