import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

test('Turn 8: server proxy enables user-scoped SWR cache for read-only admin endpoints', () => {
  const server = read('server.ts');
  const userCacheStart = server.indexOf('const GAS_USER_CACHE_TTL_MS');
  const userCacheEnd = server.indexOf('};', userCacheStart);
  const userCacheBlock = server.slice(userCacheStart, userCacheEnd);

  for (const action of [
    'getWhatsAppGatewayConfig',
    'getFeeInstallmentLedger',
    'getGranularAuditDiffs',
    'getActivityArchivalStatus',
  ]) {
    assert.ok(userCacheBlock.includes(`${action}:`), `Expected ${action} in GAS_USER_CACHE_TTL_MS`);
  }

  const nonCachedStart = server.indexOf('const isReadOnlyNonCached =');
  const nonCachedEnd = server.indexOf('if (isReadOnlyNonCached)', nonCachedStart);
  const nonCachedBlock = server.slice(nonCachedStart, nonCachedEnd);
  assert.ok(!nonCachedBlock.includes("'getWhatsAppGatewayConfig'"));
  assert.ok(!nonCachedBlock.includes("'getFeeInstallmentLedger'"));
  assert.ok(!nonCachedBlock.includes("'getGranularAuditDiffs'"));
  assert.ok(!nonCachedBlock.includes("'getActivityArchivalStatus'"));
  assert.ok(server.includes("key.includes('::getFeeInstallmentLedger::')"));
});

test('Turn 8: adminPanel removes stray Enterprise Ops calls, makes staff security non-blocking, parallelizes WA config, and guards Staff 2FA toggle', () => {
  const admin = read('src/features/adminPanel.js');

  const entStart = admin.indexOf('window.renderAdminEnterpriseOpsSubtab = function()');
  const entEnd = admin.indexOf('window.renderAdminSharingAlertsPanel = function()', entStart);
  const entBlock = admin.slice(entStart, entEnd);
  assert.ok(entBlock.includes('window.loadAdminStaffSecurityStatus(false)'));
  assert.ok(entBlock.includes("document.getElementById('admin-whatsapp-webhook-url')"));
  assert.ok(entBlock.includes("document.getElementById('admin-telegram-bot-token')"));

  const secStart = admin.indexOf('window.loadAdminStaffSecurityStatus = async function');
  const secEnd = admin.indexOf('window.toggleAdminRequireStaff2fa = async function', secStart);
  const secBlock = admin.slice(secStart, secEnd);
  assert.ok(secBlock.includes("apiCall('getStaffSecuritySettings', {}, true)"), 'staff security fetch must be silent/non-blocking');
  assert.ok(secBlock.includes('_lastStaffSecurityFetchedAtMs'));

  const toggleStart = admin.indexOf('window.toggleAdminRequireStaff2fa = async function');
  const toggleEnd = admin.indexOf('window.sendPlanExpiryRemindersNow = async function', toggleStart);
  const toggleBlock = admin.slice(toggleStart, toggleEnd);
  assert.ok(toggleBlock.includes("_requireSuperadminAction('change Staff 2FA enforcement')"));

  const waStart = admin.indexOf('window.loadAdminWhatsAppGatewayConfig = async function');
  const waEnd = admin.indexOf('window.saveAdminWhatsAppGatewayConfig = async function', waStart);
  const waBlock = admin.slice(waStart, waEnd);
  assert.ok(waBlock.includes('Promise.all(['));
  assert.ok(waBlock.includes('Status unavailable:'));

  const deskStart = admin.indexOf('window.renderAdminOutlineRepliesDesk = async function');
  const deskEnd = admin.indexOf('const total = cachedAdminOutlineRequests.length;', deskStart);
  const deskBlock = admin.slice(deskStart, deskEnd);
  assert.ok(deskBlock.includes('_inFlightAdminOutlineFetch'), 'outline replies desk must coalesce concurrent fetches');

  const bulkStart = admin.indexOf('const bulkAdminScope =');
  assert.ok(bulkStart > 0, 'bulk assign checklist must scope users for Restricted Admin');
  const bulkBlock = admin.slice(bulkStart, bulkStart + 700);
  assert.ok(bulkBlock.includes('isBatchAllowedForRestrictedAdmin(bulkAdminScope, b)'));
});

test('Turn 8: profile history, admin fees, bookstore, outline tracker, and leaderboard avoid unnecessary reloads', () => {
  const dash = read('src/features/dashboardAndProfile.js');
  assert.ok(dash.includes('const needsHistoryFetch = !hasCachedReceipts || (Date.now() - lastFetchedAt) > 60000;'));

  const auth = read('src/features/authAndNavigation.js');
  assert.ok(auth.includes('window.renderAdminFeesManager(needsFeesFetch);'));

  const books = read('src/features/bookStore.js');
  assert.ok(books.includes('const shouldFetchCouponsParallel = _bookCouponsCache.length === 0;'));
  assert.ok(books.includes('if (booksOk && ordersOk && Array.isArray(rawCoupons)) {'));

  const comm = read('src/features/communityAndAnalytics.js');
  assert.ok(comm.includes('_inFlightOutlineRequestsTracker'));
  assert.ok(comm.includes('Could not load word outline requests right now.'));
  assert.ok(comm.includes('isEmptyLbCooldown'));
  assert.ok(comm.includes('window._lastLeaderboardFetchAtMs = Date.now();'));
});
