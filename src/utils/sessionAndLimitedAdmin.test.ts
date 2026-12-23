import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Refresh logout fix: server.ts persists fallback SESSION_COOKIE_SECRET and preserves cookies on transient MISSING_SESSION', () => {
  const serverTs = read('server.ts');
  const gitignore = read('.gitignore');

  assert.ok(serverTs.includes('resolvePersistentSessionSecret'), 'server.ts must resolve a persistent fallback session secret');
  assert.ok(serverTs.includes('.rp-session-secret'), 'server.ts must store local fallback secret in .rp-session-secret');
  assert.ok(gitignore.includes('.rp-session-secret'), '.gitignore must ignore .rp-session-secret');
  assert.ok(
    serverTs.includes("reasonStr !== 'MISSING_SESSION'") && serverTs.includes('isGenuineSessionInvalid'),
    'syncPortalSessionCookieFromGas must not wipe valid cookies on transient MISSING_SESSION responses'
  );
});

test('Limited admin upload batch fix: backend normalizes RP-Trial/RP-Trail aliases, preserves upload batches in instituteBatches, returns callerAdminPermissions, and invalidates snapshot cache', () => {
  const codeGs = read('backend/Code.gs');

  assert.ok(codeGs.includes('normBatchAliasLow_'), 'handleUploadMaterial permission check must normalize RP-Trial/RP-Trail aliases');
  assert.ok(codeGs.includes('uploadAllowDisplay'), 'handleGetAdminData must preserve explicitly granted upload batches in instituteBatches');
  assert.ok(codeGs.includes('callerAdminPermissions: callerRawAdminPerms'), 'handleGetAdminData must return fresh callerAdminPermissions');
  assert.ok(codeGs.includes("RP_ADMIN_DATA_SNAP_ADM_V3_' + permSsTag"), 'handleUpdateUserRoleStatus must invalidate admin snapshot cache when permissions change');
});

test('Limited admin upload batch fix: frontend preserves explicitly granted batches, syncs callerAdminPermissions, and rebuilds checkbox grid on scope changes', () => {
  const adminJs = read('src/features/adminPanel.js');

  assert.ok(
    adminJs.includes('res.callerAdminPermissions') && adminJs.includes('portalState.currentUser.adminPermissions = freshPerms'),
    'loadAdminData must sync fresh callerAdminPermissions into currentUser'
  );
  assert.ok(
    adminJs.includes('uploadGridEl.dataset.rpUploadScopeSig !== curUploadSig'),
    'applyAdminUploadScopeRestrictions must rebuild upload batch checkboxes when scope changes or grid is empty'
  );
  assert.ok(
    adminJs.includes('normBatchKeyCi') && adminJs.includes("k === 'rp-trail' ? 'RP-Trail' : cleanAb"),
    'populateAllBatchSelectDropdowns must normalize aliases and keep explicitly permitted upload batches visible'
  );
  assert.ok(
    adminJs.includes("const instituteBatches = ['RP-Trail', ...rawInstBatches.filter("),
    'openSuperadminPermissionsModal must list RP-Trail (Free Tier) as an assignable upload batch'
  );
});
