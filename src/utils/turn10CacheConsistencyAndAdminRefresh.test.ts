import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const read = (rel: string): string => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

test('Turn 10: server uses monotonic gasCacheGeneration to prevent stale in-flight reads from poisoning cache after writes', () => {
  const server = read('server.ts');
  assert.match(server, /let gasCacheGeneration = 0;/);
  assert.match(server, /const reqCacheGen = gasCacheGeneration;/);
  assert.match(server, /if \(expectedGen !== gasCacheGeneration\) return;/);
  assert.match(server, /const bgGen = gasCacheGeneration;/);
  assert.match(server, /storeCacheResult\(bgKey, cacheInfo\.ttlMs, cacheInfo\.swrMs, r, bgGen\);/);
  assert.match(server, /const warmGen = gasCacheGeneration;/);
  assert.match(server, /if \(finalRes\.ok && finalRes\.isJson && warmGen === gasCacheGeneration\)/);

  const invStart = server.indexOf('function invalidateGasCacheForScope');
  const invBlock = server.slice(invStart, invStart + 1400);
  const bumps = (invBlock.match(/gasCacheGeneration \+= 1;/g) || []).length;
  assert.ok(bumps >= 3, 'invalidateGasCacheForScope must bump gasCacheGeneration on publicStats, global, and user_shared invalidations');
});

test('Turn 10: client guards _shortReadCache writes against mutation races, emits afterSwrRefresh, and invalidates all caches across mutations', () => {
  const hooks = read('src/core/hooks.ts');
  assert.ok(hooks.includes("'afterSwrRefresh'"), 'hooks.ts must declare afterSwrRefresh');

  const api = read('src/features/apiAndCore.js');
  assert.match(api, /let _shortReadCacheGen = 0;/);
  assert.match(api, /_shortReadCacheGen \+= 1;/);
  assert.match(api, /_lastDashboardSyncOkTs = 0;/);
  assert.match(api, /if \(canShortCache && result && result\.success && readCacheGen === _shortReadCacheGen\)/);
  assert.match(api, /portalHooks\.emit\('afterSwrRefresh', action, payload, result\)/);
  assert.match(api, /portalHooks\.on\('afterSwrRefresh'/);

  const crossIdx = api.indexOf('const CROSS_PORTAL_MUTATION_ACTIONS');
  const crossBlock = api.slice(crossIdx, crossIdx + 2200);
  for (const act of [
    'uploadMaterial',
    'deleteMaterial',
    'saveLiveClasses',
    'updateUserBatch',
    'bulkUpdateUserBatches',
    'updateUserRoleStatus',
    'adminReplyFeedback',
    'replyWordOutlineRequest',
    'reviewShorthandPad',
    'saveBook',
    'saveFeeConfig',
  ]) {
    assert.ok(crossBlock.includes(`'${act}'`), `CROSS_PORTAL_MUTATION_ACTIONS must include ${act}`);
  }
  assert.match(api, /window\.resetLoadedMaterialTabsCache\(\{ clearSwr: MATERIAL_MUTATION_ACTIONS\.has\(action\) \}\)/);
  assert.match(api, /window\.invalidateAdminCachesAndCooldowns\(action\)/);
  assert.match(api, /!window\._isLoadingAdminData && typeof window\.loadAdminData === 'function'/);
});

test('Turn 10: admin mutations clear cooldowns/caches and force-refresh cleanly without logout/login, and empty table shows loading state', () => {
  const admin = read('src/features/adminPanel.js');
  assert.match(admin, /export function invalidateAdminCachesAndCooldowns/);
  assert.match(admin, /window\.invalidateAdminCachesAndCooldowns = invalidateAdminCachesAndCooldowns;/);
  assert.match(admin, /const hasCoreArrays = Array\.isArray\(parsed\.data\.users\) && parsed\.data\.users\.length > 0 && Array\.isArray\(parsed\.data\.materials\) && parsed\.data\.materials\.length > 0;/);
  assert.match(admin, /if \(!Array\.isArray\(portalState\.adminData\.materials\)\) portalState\.adminData\.materials = \[\];/);
  assert.match(admin, /if \(window\._isLoadingAdminData && !search\)/);
  assert.ok(
    (admin.match(/loadAdminData\(true, \{ forceFresh: true \}\)/g) || []).length >= 3,
    'bulk update, bulk delete, and single delete must call loadAdminData(true, { forceFresh: true })'
  );

  const dash = read('src/features/dashboardAndProfile.js');
  assert.match(dash, /export function clearAllMaterialSwrCaches\(/);
  assert.match(dash, /if \(options && options\.clearSwr\) \{\s*clearAllMaterialSwrCaches\(\);/);

  const books = read('src/features/bookStore.js');
  assert.match(books, /window\._rpAdminBooksInvalidate = \(\) => \{ _adminBooksLastFetchedAt = 0; \};/);
});
