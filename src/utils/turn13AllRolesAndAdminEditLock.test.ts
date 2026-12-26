import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  canAdminEditMaterialItem,
  canAdminUploadMaterialScope,
  getRestrictedAdminBatchScope,
  isBatchAllowedForRestrictedAdmin,
  encodeAdminPermissionConfig,
} from './permissions.ts';
import { resolveMonitoredBatchesForUser } from './batchMonitorRole.ts';

function readText(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

function extractGasFunction(source: string, fnSignaturePrefix: string): string {
  const start = source.indexOf(fnSignaturePrefix);
  assert.notEqual(start, -1, `Expected GAS function starting with ${fnSignaturePrefix}`);
  const afterHeader = source.indexOf('{', start);
  assert.notEqual(afterHeader, -1, `Expected opening brace for ${fnSignaturePrefix}`);
  const nextTopFn = source.indexOf('\nfunction ', afterHeader);
  const rawSlice = nextTopFn === -1 ? source.slice(start) : source.slice(start, nextTopFn);
  const lastBrace = rawSlice.lastIndexOf('}');
  assert.notEqual(lastBrace, -1, `Expected closing brace for ${fnSignaturePrefix}`);
  return rawSlice.slice(0, lastBrace + 1);
}

function loadCodeGsFunctions(opts?: {
  users?: Array<Record<string, unknown>>;
  materials?: Array<Record<string, unknown>>;
  settings?: Array<Record<string, unknown>>;
  batches?: Array<Record<string, unknown>>;
}) {
  const code = readText('backend/Code.gs');
  const users = opts?.users || [];
  const materials = opts?.materials || [];
  const settings = opts?.settings || [];
  const batches = opts?.batches || [];

  const extracted = [
    extractGasFunction(code, 'function getRestrictedAdminBatchScopeServer_('),
    extractGasFunction(code, 'function isBatchAllowedForRestrictedAdminServer_('),
    extractGasFunction(code, 'function hasAdminSubtabPermissionServer_('),
    extractGasFunction(code, 'function resolveCallerContextForMaterials_('),
    extractGasFunction(code, 'function canAdminCallerViewMaterialByPerms_('),
    extractGasFunction(code, 'function canCallerViewMaterial_('),
    extractGasFunction(code, 'function normalizeServerUploadMaterialTypeKey('),
    extractGasFunction(code, 'function checkServerAdminUploadScope('),
  ].join('\n\n');

  const deps = {
    Utilities: {
      formatDate: (_d: Date, _tz: string, fmt: string) =>
        fmt === 'yyyy-MM-dd' ? '2026-12-23' : '2026-12-23T08:00:00Z',
    },
    DbConnectionManager: {
      getTimeZone: () => 'Asia/Kolkata',
    },
    getSheetData: (sheetName: string) => {
      if (sheetName === 'USERS') return users;
      if (sheetName === 'MATERIALS') return materials;
      if (sheetName === 'SETTINGS') return settings;
      if (sheetName === 'INSTITUTE_BATCHES') return batches;
      return [];
    },
    readUserSettingsFromRow: (row: Record<string, unknown>) => {
      try {
        if (row.SettingsJson && String(row.SettingsJson).trim().startsWith('{')) {
          return JSON.parse(String(row.SettingsJson));
        }
      } catch (_e) {}
      return {};
    },
    isMemberAllAccessActive: (role: string, prefs: Record<string, unknown>, row: Record<string, unknown>) => {
      if (String(role).toLowerCase() !== 'member') return false;
      const exp = String((prefs && prefs.membershipValidUntil) || row.MembershipValidUntil || '').trim();
      if (!exp || exp === '-') return true;
      return exp >= '2026-12-23';
    },
    normalizeUserBatchesWithFreeTier: (val: unknown) => {
      const s = String(val || '').trim();
      return s && s !== '-' ? s : 'RP-Trail';
    },
    normalizeSheetDateYmd_: (val: unknown) => {
      const s = String(val || '').trim();
      if (!s || s === '-') return '';
      const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : s;
    },
    parseFeeConfigSettings: () => ({}),
    computeUserAllowedTabsFromBatchesServer_: () => 'ALL',
    mapMaterialTypeToSpecialCourseModule_: (t: unknown) => {
      const norm = String(t || '').toLowerCase().replace(/[-_\s]/g, '').trim();
      if (norm === 'word' || norm === 'words' || norm === 'outline') return 'words';
      if (norm === 'videocourse' || norm === 'video') return 'videocourse';
      return norm;
    },
    normalizePortalRole: (r: unknown) => String(r || 'user').toLowerCase().trim(),
    sanitizeInput: (s: unknown) => String(s ?? '').trim(),
  };

  const factory = new Function(
    'deps',
    `
    const {
      Utilities,
      DbConnectionManager,
      getSheetData,
      readUserSettingsFromRow,
      isMemberAllAccessActive,
      normalizeUserBatchesWithFreeTier,
      normalizeSheetDateYmd_,
      parseFeeConfigSettings,
      computeUserAllowedTabsFromBatchesServer_,
      mapMaterialTypeToSpecialCourseModule_,
      normalizePortalRole,
      sanitizeInput
    } = deps;
    ${extracted}
    return {
      getRestrictedAdminBatchScopeServer_,
      isBatchAllowedForRestrictedAdminServer_,
      hasAdminSubtabPermissionServer_,
      resolveCallerContextForMaterials_,
      canAdminCallerViewMaterialByPerms_,
      canCallerViewMaterial_,
      normalizeServerUploadMaterialTypeKey,
      checkServerAdminUploadScope
    };
    `,
  );

  return factory(deps) as Record<string, (...args: unknown[]) => unknown>;
}

test('Promoted User->Admin edit lock: canAdminEditMaterialItem blocks other batches, disallowed types, and superadmin items', () => {
  const perms = encodeAdminPermissionConfig(
    ['content', 'users'],
    ['pdf', 'audio'],
    ['BatchA', 'RP-Trial'],
    { matAllowFree: false, matBatches: ['BatchA'] },
  );

  // Entitled batch & permitted type -> edit allowed
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M1', Type: 'pdf', TargetBatch: 'BatchA', AccessLevel: 'user' }, 'admin').allowed,
    true,
  );

  // RP-Trail alias normalization matches RP-Trial entitlement -> edit allowed
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M2', Type: 'audio', TargetBatch: 'RP-Trail', AccessLevel: 'user' }, 'admin').allowed,
    true,
  );

  // Different paid batch (BatchB) -> edit STRICTLY BLOCKED even if admin bought BatchB personally
  const crossBatch = canAdminEditMaterialItem(
    perms,
    { ID: 'M3', Type: 'pdf', TargetBatch: 'BatchB', AccessLevel: 'user' },
    'admin',
  );
  assert.equal(crossBatch.allowed, false);

  // Disallowed material type inside BatchA -> edit STRICTLY BLOCKED
  const disallowedType = canAdminEditMaterialItem(
    perms,
    { ID: 'M4', Type: 'cbttest', TargetBatch: 'BatchA', AccessLevel: 'user' },
    'admin',
  );
  assert.equal(disallowedType.allowed, false);

  // Superadmin-only material inside BatchA -> edit STRICTLY BLOCKED for Admin, allowed for Superadmin
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M5', Type: 'pdf', TargetBatch: 'BatchA', AccessLevel: 'superadmin' }, 'admin').allowed,
    false,
  );
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M5', Type: 'pdf', TargetBatch: 'BatchA', AccessLevel: 'superadmin' }, 'superadmin').allowed,
    true,
  );

  // Global ALL material cannot be edited by batch-restricted Admin
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M6', Type: 'pdf', TargetBatch: 'ALL', AccessLevel: 'public' }, 'admin').allowed,
    false,
  );

  // Multi-batch material containing an unpermitted batch cannot be edited by BatchA-only Admin
  assert.equal(
    canAdminEditMaterialItem(perms, { ID: 'M7', Type: 'pdf', TargetBatch: 'BatchA, BatchB', AccessLevel: 'user' }, 'admin').allowed,
    false,
  );

  // Non-admin roles cannot edit materials
  assert.equal(canAdminEditMaterialItem('ALL', { ID: 'M1', Type: 'pdf', TargetBatch: 'RP-Trail' }, 'user').allowed, false);
  assert.equal(canAdminEditMaterialItem('ALL', { ID: 'M1', Type: 'pdf', TargetBatch: 'RP-Trail' }, 'member').allowed, false);
  assert.equal(canAdminEditMaterialItem('ALL', { ID: 'M1', Type: 'pdf', TargetBatch: 'RP-Trail' }, 'guest').allowed, false);
});

test('getRestrictedAdminBatchScope works identically with both User object and raw permission string', () => {
  const raw = 'content;TYPES=pdf;BATCHES=SSC 2026;MAT_BATCHES=SSC 2026,RP-Trial';
  const fromObj = getRestrictedAdminBatchScope({ role: 'admin', adminPermissions: raw });
  const fromStr = getRestrictedAdminBatchScope(raw);

  assert.equal(fromObj.isRestricted, true);
  assert.equal(fromStr.isRestricted, true);
  assert.deepEqual(fromObj.allowedBatches, ['SSC 2026', 'RP-Trial']);
  assert.deepEqual(fromStr.allowedBatches, ['SSC 2026', 'RP-Trial']);
  assert.equal(isBatchAllowedForRestrictedAdmin(fromStr, 'RP-Trail'), true);
  assert.equal(isBatchAllowedForRestrictedAdmin(fromStr, 'SSC 2026'), true);
  assert.equal(isBatchAllowedForRestrictedAdmin(fromStr, 'High Court 100'), false);

  // Free Tier / RP-Trail alias normalization in canAdminUploadMaterialScope
  assert.equal(canAdminUploadMaterialScope('content;BATCHES=RP-Trial', 'pdf', 'RP-Trail', 'admin').allowed, true);
  assert.equal(canAdminUploadMaterialScope('content;BATCHES=BatchA', 'pdf', 'global', 'admin').allowed, false);
});

test('Backend Code.gs: promoted User->Admin with 0 bought batches accesses Free Batch & LearningTyping, stays blocked from unbought BatchB, and unlocks bought BatchB without edit rights', () => {
  const users = [
    {
      UserID: 'U-ADM-FREE',
      Role: 'admin',
      Batch: 'RP-Trail',
      StudentTabPermissions: 'dashboard',
      AdminPermissions: 'content;TYPES=pdf,audio;BATCHES=BatchA;MAT_FREE=0',
      SettingsJson: JSON.stringify({ enrollmentValidUntil: '' }),
    },
    {
      UserID: 'U-ADM-BOUGHT-B',
      Role: 'admin',
      Batch: 'RP-Trail, BatchB',
      StudentTabPermissions: 'ALL',
      AdminPermissions: 'content;TYPES=pdf;BATCHES=BatchA',
      SettingsJson: JSON.stringify({ enrollmentValidUntil: '2027-03-31' }),
    },
    {
      UserID: 'U-ADM-EXPIRED-B',
      Role: 'admin',
      Batch: 'RP-Trail, BatchB',
      StudentTabPermissions: 'ALL',
      AdminPermissions: 'content;TYPES=pdf;BATCHES=BatchA',
      SettingsJson: JSON.stringify({ enrollmentValidUntil: '2026-01-01' }),
    },
    {
      UserID: 'U-FREE-STU',
      Role: 'user',
      Batch: 'RP-Trail',
      StudentTabPermissions: 'ALL',
      SettingsJson: JSON.stringify({}),
    },
    {
      UserID: 'U-MEM-ACTIVE',
      Role: 'member',
      Batch: 'RP-Trail',
      MembershipValidUntil: '2027-06-01',
      StudentTabPermissions: 'ALL',
      SettingsJson: JSON.stringify({
        membershipValidUntil: '2027-06-01',
        memberAccessScope: 'ALL_PAST_CURRENT_UPCOMING',
      }),
    },
  ];

  const gas = loadCodeGsFunctions({ users });

  const matFreePdf = { Type: 'pdf', AccessLevel: 'user', TargetBatch: 'RP-Trail' };
  const matAllPublic = { Type: 'pdf', AccessLevel: 'public', TargetBatch: 'ALL' };
  const matLearningTyping = { Type: 'learningtyping', AccessLevel: 'user', TargetBatch: 'BatchB' };
  const matBatchA = { Type: 'pdf', AccessLevel: 'user', TargetBatch: 'BatchA' };
  const matBatchB = { Type: 'pdf', AccessLevel: 'user', TargetBatch: 'BatchB' };
  const matMemberOnly = { Type: 'pdf', AccessLevel: 'member', TargetBatch: 'ALL' };
  const matAdminOnlyGlobal = { Type: 'pdf', AccessLevel: 'admin', TargetBatch: 'ALL' };
  const matSuperadminOnly = { Type: 'pdf', AccessLevel: 'superadmin', TargetBatch: 'BatchA' };

  // 1. Promoted User->Admin (0 bought paid batches, Batch='RP-Trail', restricted to upload/view BatchA, even with MAT_FREE=0)
  const ctxAdmFree = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-ADM-FREE', _verifiedRole: 'admin' });
  assert.equal(gas.canCallerViewMaterial_(matFreePdf, ctxAdmFree), true, 'Admin with 0 paid batches must keep Free Batch access');
  assert.equal(gas.canCallerViewMaterial_(matAllPublic, ctxAdmFree), true, 'Admin with 0 paid batches must keep ALL public access');
  assert.equal(gas.canCallerViewMaterial_(matLearningTyping, ctxAdmFree), true, 'Admin must keep Touch-Typing Studio access');
  assert.equal(gas.canCallerViewMaterial_(matBatchA, ctxAdmFree), true, 'Admin can view entitled admin BatchA');
  assert.equal(gas.canCallerViewMaterial_(matBatchB, ctxAdmFree), false, 'Admin MUST NOT view unbought paid BatchB when restricted to BatchA');
  assert.equal(gas.canCallerViewMaterial_(matSuperadminOnly, ctxAdmFree), false, 'Admin MUST NOT view superadmin-only material');

  // 2. Same Admin after personally buying BatchB: can VIEW BatchB as buyer, STILL CANNOT upload/edit BatchB!
  const ctxAdmBoughtB = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-ADM-BOUGHT-B', _verifiedRole: 'admin' });
  assert.equal(gas.canCallerViewMaterial_(matBatchB, ctxAdmBoughtB), true, 'Admin who bought BatchB must view BatchB material');
  assert.equal(gas.canCallerViewMaterial_(matFreePdf, ctxAdmBoughtB), true, 'Admin who bought BatchB keeps Free Batch');
  assert.equal(
    (gas.checkServerAdminUploadScope({ _verifiedUserId: 'U-ADM-BOUGHT-B', _verifiedRole: 'admin' }, 'pdf', 'BatchB') as { allowed: boolean }).allowed,
    false,
    'Admin who personally bought BatchB still CANNOT upload or edit BatchB when entitled only to BatchA',
  );
  assert.equal(
    (gas.checkServerAdminUploadScope({ _verifiedUserId: 'U-ADM-BOUGHT-B', _verifiedRole: 'admin' }, 'pdf', 'BatchA') as { allowed: boolean }).allowed,
    true,
    'Admin entitled to BatchA can still upload into BatchA',
  );

  // 3. Admin whose personal BatchB expired reverts personal view on BatchB to false while keeping Free Batch & BatchA admin access
  const ctxAdmExpiredB = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-ADM-EXPIRED-B', _verifiedRole: 'admin' });
  assert.equal(gas.canCallerViewMaterial_(matFreePdf, ctxAdmExpiredB), true);
  assert.equal(gas.canCallerViewMaterial_(matBatchA, ctxAdmExpiredB), true);
  assert.equal(gas.canCallerViewMaterial_(matBatchB, ctxAdmExpiredB), false);

  // 4. Guest, Free User (also checks Monitor base role), Active Member, and Superadmin invariants
  const ctxGuest = gas.resolveCallerContextForMaterials_({});
  assert.equal(gas.canCallerViewMaterial_(matAllPublic, ctxGuest), true);
  assert.equal(gas.canCallerViewMaterial_(matFreePdf, ctxGuest), false);
  assert.equal(gas.canCallerViewMaterial_(matBatchA, ctxGuest), false);
  assert.equal(gas.canCallerViewMaterial_(matMemberOnly, ctxGuest), false);
  assert.equal(gas.canCallerViewMaterial_(matAdminOnlyGlobal, ctxGuest), false);

  const ctxFreeUser = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-FREE-STU', _verifiedRole: 'user' });
  assert.equal(gas.canCallerViewMaterial_(matFreePdf, ctxFreeUser), true);
  assert.equal(gas.canCallerViewMaterial_(matBatchA, ctxFreeUser), false);
  assert.equal(gas.canCallerViewMaterial_(matMemberOnly, ctxFreeUser), false);
  assert.equal(gas.canCallerViewMaterial_(matAdminOnlyGlobal, ctxFreeUser), false);

  // Batch Monitor inherits ZERO extra material viewing rights beyond underlying student role
  const monitoredBatches = resolveMonitoredBatchesForUser({ userId: 'U-FREE-STU', role: 'user' }, { BatchA: ['U-FREE-STU'] });
  assert.deepEqual(monitoredBatches, ['BatchA']);
  assert.equal(gas.canCallerViewMaterial_(matBatchA, ctxFreeUser), false, 'Batch Monitor status grants 0 extra material access');

  const ctxMember = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-MEM-ACTIVE', _verifiedRole: 'member' });
  assert.equal(gas.canCallerViewMaterial_(matMemberOnly, ctxMember), true);
  assert.equal(gas.canCallerViewMaterial_(matBatchB, ctxMember), true);
  assert.equal(gas.canCallerViewMaterial_(matAdminOnlyGlobal, ctxMember), false);

  const ctxSuper = gas.resolveCallerContextForMaterials_({ _verifiedUserId: 'U-SUPER', _verifiedRole: 'superadmin' });
  assert.equal(gas.canCallerViewMaterial_(matSuperadminOnly, ctxSuper), true);
  assert.equal(gas.canCallerViewMaterial_(matBatchB, ctxSuper), true);
});

test('Backend Code.gs: server subtab enforcement blocks missing content/users permissions', () => {
  const users = [
    { UserID: 'ADM-USERS-ONLY', Role: 'admin', AdminPermissions: 'users;BATCHES=BatchA' },
    { UserID: 'ADM-CONTENT-ONLY', Role: 'admin', AdminPermissions: 'content,livetests;TYPES=pdf;BATCHES=BatchA' },
  ];
  const gas = loadCodeGsFunctions({ users });

  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ADM-USERS-ONLY', _verifiedRole: 'admin' }, 'users'), true);
  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ADM-USERS-ONLY', _verifiedRole: 'admin' }, 'content'), false);
  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ADM-CONTENT-ONLY', _verifiedRole: 'admin' }, 'upload'), true);
  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ADM-CONTENT-ONLY', _verifiedRole: 'admin' }, 'users'), false);
  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ADM-CONTENT-ONLY', _verifiedRole: 'superadmin' }, 'fees'), true);
  assert.equal(gas.hasAdminSubtabPermissionServer_({ _verifiedUserId: 'ANY', _verifiedRole: 'user' }, 'content'), false);
});

test('Code-level security and UI lock invariants hold across backend/Code.gs, frontend modules, and server.ts', () => {
  const codeGs = readText('backend/Code.gs');
  const adminPanelJs = readText('src/features/adminPanel.js');
  const typingJs = readText('src/features/typingAndEvaluation.js');
  const mediaJs = readText('src/features/mediaAndDictation.js');
  const communityJs = readText('src/features/communityAndAnalytics.js');
  const serverTs = readText('server.ts');

  // 1. Server updateMaterial validates BOTH existing material scope AND next effective scope & blocks extraMetaJson.TargetBatch smuggling
  assert.ok(/updIncomingBatchPre/.test(codeGs), 'handleUpdateMaterial should extract updIncomingBatchPre before merge');
  assert.ok(/rowScopeCheck\s*=\s*checkServerAdminUploadScope/.test(codeGs), 'handleUpdateMaterial should validate existing row scope');
  assert.ok(/nextScopeCheck\s*=\s*checkServerAdminUploadScope/.test(codeGs), 'handleUpdateMaterial should validate next effective scope');
  assert.ok(/updScopeCheck\s*=\s*checkServerAdminUploadScope/.test(codeGs), 'handleUpdateMaterial should validate incoming targetBatch scope');

  // 2. Delete material strictly reserved for superadmin in frontend and backend
  assert.ok(/Only Superadmin can delete uploaded materials/.test(adminPanelJs), 'Delete material must stay Superadmin only');

  // 3. Admin panel material edit / bulk update / quick DL / preview / table lock checks
  assert.ok(/canAdminEditMaterialItem/.test(adminPanelJs), 'adminPanel.js must import and enforce canAdminEditMaterialItem');
  assert.ok(/Outside Your Edit Scope/.test(adminPanelJs), 'adminPanel.js preview must display Outside Your Edit Scope lock note');
  assert.ok(/Locked item/.test(adminPanelJs), 'adminPanel.js bulk update must reject locked items');

  // 4. Promoted admin personal access to Free Batch & bought batches wired cleanly in typingAndEvaluation, mediaAndDictation, communityAndAnalytics, server.ts
  assert.ok(/isFreeBatchOrOpenAllForAdmin/.test(typingJs), 'typingAndEvaluation.js must preserve Free Batch access for promoted admins');
  assert.ok(/isPersonallyBoughtActiveBatch/.test(typingJs), 'typingAndEvaluation.js must allow personally bought batches for admins');
  assert.ok(/isBatchAllowedForRestrictedAdmin/.test(mediaJs), 'mediaAndDictation.js must enforce restricted admin scope');
  assert.ok(/adminScopeList/.test(communityJs), 'communityAndAnalytics.js must merge admin scope list');
  assert.ok(!serverTs.includes('/api/live-test-reminders'), 'Dead Express reminders route must be removed');
});
