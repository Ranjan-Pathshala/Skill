import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_AND_ABOVE_ACTIONS,
  SUPERADMIN_ONLY_ACTIONS,
  canUserPerformAction,
  normalizePortalRole,
} from './rbac.ts';

const read = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

function extractGsMap(code: string, varName: string): Set<string> {
  const m = code.match(new RegExp(`var\\s+${varName}\\s*=\\s*\\{([\\s\\S]*?)\\};`));
  if (!m) return new Set();
  return new Set(Array.from(m[1].matchAll(/['"]([A-Za-z0-9_]+)['"]\s*:\s*true/g)).map((x) => x[1]));
}

test('rbac.ts stays in full parity with backend/Code.gs SUPERADMIN_ONLY_ACTIONS and ADMIN_ONLY_ACTIONS', () => {
  const codeGs = read('backend/Code.gs');
  const gsSuper = extractGsMap(codeGs, 'SUPERADMIN_ONLY_ACTIONS');
  const gsAdmin = extractGsMap(codeGs, 'ADMIN_ONLY_ACTIONS');

  const missingInTsSuper = [...gsSuper].filter((a) => !SUPERADMIN_ONLY_ACTIONS.has(a));
  const extraInTsSuper = [...SUPERADMIN_ONLY_ACTIONS].filter((a) => !gsSuper.has(a));
  assert.deepEqual(missingInTsSuper, [], `SUPERADMIN_ONLY_ACTIONS missing in rbac.ts: ${missingInTsSuper.join(', ')}`);
  assert.deepEqual(extraInTsSuper, [], `SUPERADMIN_ONLY_ACTIONS extra in rbac.ts: ${extraInTsSuper.join(', ')}`);

  const missingInTsAdmin = [...gsAdmin].filter((a) => !ADMIN_AND_ABOVE_ACTIONS.has(a) && !SUPERADMIN_ONLY_ACTIONS.has(a));
  assert.deepEqual(missingInTsAdmin, [], `ADMIN_ONLY_ACTIONS missing in rbac.ts: ${missingInTsAdmin.join(', ')}`);

  // getBookOrders is self-scoped for students and all-orders for admins in Code.gs
  assert.ok(!ADMIN_AND_ABOVE_ACTIONS.has('getBookOrders'));
});

test('canUserPerformAction enforces boundaries across guest, user, monitor, member, admin, and superadmin', () => {
  assert.equal(normalizePortalRole('batch_monitor'), 'user');
  assert.equal(canUserPerformAction({ userId: 'GUEST', role: 'guest' }, 'getBookOrders'), false);
  assert.equal(canUserPerformAction({ userId: 'U1', role: 'user' }, 'getBookOrders'), true);
  assert.equal(canUserPerformAction({ userId: 'M1', role: 'member' }, 'getAdminData'), false);
  assert.equal(canUserPerformAction({ userId: 'MON1', role: 'monitor' }, 'uploadMaterial'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'uploadMaterial'), true);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'saveEvaluationRules'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'manageSubtab'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'saveBookCoupons'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'saveBookBundleEmiConfig'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'saveStaffSecuritySettings'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'testAlertWebhook'), false);
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'bulkPromoteBatchUsers'), true);
  assert.equal(canUserPerformAction({ userId: 'SA1', role: 'superadmin' }, 'saveEvaluationRules'), true);
  assert.equal(canUserPerformAction({ userId: 'SA1', role: 'superadmin' }, 'manageSubtab'), true);
  assert.equal(canUserPerformAction({ userId: 'SA1', role: 'superadmin' }, 'saveStaffSecuritySettings'), true);
});

test('server.ts normalizes rp-trial to rp-trail for regular users in live-test reminders', () => {
  const serverTs = read('server.ts');
  assert.ok(
    serverTs.includes("const matchesUserBatch = isGlobalReminder || targetParts.some((b) => callerBatchesLow.includes(b === 'rp-trial' ? 'rp-trail' : b));"),
    'Non-admin live-test reminder matching must normalize rp-trial to rp-trail'
  );
});

test('restricted admin batch isolation covers analytics, leaderboard, discussions, and batch manager', () => {
  const admin = read('src/features/adminPanel.js');

  assert.ok(admin.includes('const perfAdminScope = perfRoleLow === \'admin\' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };'));
  assert.ok(admin.includes('const lbAdminScope = lbRoleLow === \'admin\' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };'));
  assert.ok(admin.includes('const discAdminScope = discRoleLow === \'admin\' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };'));
  assert.ok(admin.includes('const ubmAdminScope = ubmRoleLow === \'admin\' ? getRestrictedAdminBatchScope(portalState.currentUser) : { isRestricted: false };'));
  assert.ok(admin.includes('if (ubmAdminScope.isRestricted && !isBatchAllowedForRestrictedAdmin(ubmAdminScope, b)) return;'));
});

test('superadmin-only client handlers guard before mutating local state or calling backend', () => {
  const admin = read('src/features/adminPanel.js');
  const bookStore = read('src/features/bookStore.js');
  const media = read('src/features/mediaAndDictation.js');
  const comm = read('src/features/communityAndAnalytics.js');

  // adminPanel.js helper & guards
  assert.ok(admin.includes('function _requireSuperadminAction('));
  for (const label of [
    "update auto-delete policy",
    "purge expired materials",
    "manage subtab categories",
    "rename subtab categories",
    "delete subtab categories",
    "change maintenance mode settings",
    "reset maintenance mode settings",
    "configure system automation triggers",
    "change mandatory mobile verification settings",
    "update WhatsApp OTP gateway settings",
    "run cloud database backups",
    "archive old test history rows",
    "archive old activity logs",
    "update auto-schedule triggers",
  ]) {
    assert.ok(admin.includes(`_requireSuperadminAction('${label}')`), `Missing superadmin guard: ${label}`);
  }

  // bookStore.js guards
  assert.ok(bookStore.includes("Only Superadmin can create or edit book coupons."));
  assert.ok(bookStore.includes("Only Superadmin can delete book coupons."));
  assert.ok(bookStore.includes("Only Superadmin can update Bundle Comparison & EMI settings."));
  assert.ok(bookStore.includes("Only Superadmin can reset Bundle Comparison & EMI settings."));

  // mediaAndDictation.js guard placed BEFORE delete portalState.allEvaluationRules[key]
  const delRuleIdx = media.indexOf('export async function deleteEvaluationRuleByKey(');
  const guardIdx = media.indexOf("Only Superadmin can delete evaluation rules.", delRuleIdx);
  const mutateIdx = media.indexOf('delete portalState.allEvaluationRules[key];', delRuleIdx);
  assert.ok(delRuleIdx >= 0 && guardIdx > delRuleIdx && guardIdx < mutateIdx, 'deleteEvaluationRuleByKey must check superadmin before mutating local rules');

  // communityAndAnalytics.js guards
  assert.ok(comm.includes("Only Superadmin can test alert webhooks."));
  assert.ok(comm.includes("Only Superadmin can remove the common Telegram channel."));
  assert.ok(comm.includes("Only Superadmin can update batch Telegram channels."));
  assert.ok(comm.includes("Only Superadmin can delete batch Telegram channels."));
  assert.ok(comm.includes("Only Superadmin can change auto-alert schedules."));
  assert.ok(comm.includes("Only Superadmin can save Telegram channel settings."));
  assert.ok(comm.includes("Only Superadmin can update WhatsApp community group settings."));
});
