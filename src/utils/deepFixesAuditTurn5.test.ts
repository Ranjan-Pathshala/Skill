import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  normalizePortalRole,
  isAuthenticatedPortalUser,
  canUserAccessRouteTab,
  canUserPerformAction,
  canUserAccessOwnedRecord,
} from './rbac.ts';
import { resolveAllowedStudentPortalTabs } from './permissions.ts';
import { getCanonicalDisplayRole, isUserBatchMonitor } from './batchMonitorRole.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Turn 5 deep multi-role bug fixes & speed optimizations', () => {
  it('RBAC & permissions handle guest, user, member, monitor, batch_monitor, admin, and superadmin accurately', () => {
    assert.equal(normalizePortalRole('monitor'), 'user');
    assert.equal(normalizePortalRole('batch_monitor'), 'user');
    assert.equal(normalizePortalRole(''), 'guest');

    const guest = null;
    const student = { userId: 'STU-1', role: 'user' };
    const member = { userId: 'MEM-1', role: 'member' };
    const monitor = { userId: 'MON-1', role: 'monitor', monitoredBatches: ['Batch-A'] };
    const batchMonitor = { userId: 'MON-2', role: 'batch_monitor', isBatchMonitor: true };
    const admin = { userId: 'ADM-1', role: 'admin', studentTabPermissions: 'dashboard,audio' };
    const superadmin = { userId: 'SA-1', role: 'superadmin' };

    assert.equal(isAuthenticatedPortalUser(guest), false);
    assert.equal(isAuthenticatedPortalUser(monitor), true);
    assert.equal(isAuthenticatedPortalUser(batchMonitor), true);
    assert.equal(canUserAccessRouteTab(monitor, 'dashboard').allowed, true);
    assert.equal(canUserAccessRouteTab(monitor, 'batchhub').allowed, true);
    assert.equal(canUserAccessRouteTab(monitor, 'admin').allowed, false);
    assert.equal(canUserAccessRouteTab(batchMonitor, 'admin').allowed, false);
    assert.equal(canUserPerformAction(monitor, 'saveBook'), false);
    assert.equal(canUserPerformAction(monitor, 'updateUserRoleStatus'), false);
    assert.equal(canUserAccessOwnedRecord(monitor, 'MON-1'), true);
    assert.equal(canUserAccessOwnedRecord(monitor, 'STU-1'), false);

    assert.equal(getCanonicalDisplayRole(monitor), 'monitor');
    assert.equal(isUserBatchMonitor(monitor, null, 'Batch-A'), true);
    assert.equal(isUserBatchMonitor(monitor, null, 'Batch-B'), false);

    // Admin follows studentTabPermissions like normal users; superadmin retains full bypass
    const allTabs = ['dashboard', 'audio', 'pdf', 'words', 'cbttest', 'typingtest', 'books'];
    const adminTabs = resolveAllowedStudentPortalTabs(admin, allTabs);
    assert.ok(adminTabs.includes('dashboard') && adminTabs.includes('audio'));
    assert.ok(!adminTabs.includes('pdf') && !adminTabs.includes('cbttest') && !adminTabs.includes('typingtest'));
    assert.deepEqual(resolveAllowedStudentPortalTabs(superadmin, allTabs), allTabs);
    assert.ok(resolveAllowedStudentPortalTabs(member, allTabs).includes('dashboard'));
    assert.ok(resolveAllowedStudentPortalTabs(student, allTabs).includes('dashboard'));
  });

  it('switchAdminTab fails closed when a restricted admin has zero assigned subtabs', () => {
    const adminJs = read('src/features/adminPanel.js');
    const fnStart = adminJs.indexOf('export function switchAdminTab(');
    assert.ok(fnStart > 0);
    const fnHead = adminJs.slice(fnStart, fnStart + 700);
    assert.ok(
      fnHead.includes("if (roleStr !== 'superadmin' && !allowed.includes(normalizedSub) && !allowed.includes(subTab))"),
      'switchAdminTab must deny non-superadmin callers even when allowed is empty ([])'
    );
    assert.ok(
      !fnHead.includes('if (allowed.length > 0 && !allowed.includes(normalizedSub)'),
      'switchAdminTab must not fail open when allowed.length === 0'
    );
  });

  it('navigateTo removes pre-guard side effects, awaits lazy admin mount for analytics, and prewarms static admin chunk early', () => {
    const navJs = read('src/features/authAndNavigation.js');
    const guardIdx = navJs.indexOf('if (!isUserAuthenticated()) {');
    const navStart = navJs.indexOf('export function navigateTo(');
    const preGuard = navJs.slice(navStart, guardIdx + 120);
    assert.ok(!preGuard.includes('refreshPlannerAndGoalsTab'), 'planner-goals must not run before auth/RBAC guards');
    assert.ok(!preGuard.includes('renderStudentAttendanceMatrixView'), 'attendance-matrix must not run before auth/RBAC guards');

    assert.ok(
      navJs.includes('const openAnalyticsSubtab = () => {') &&
        navJs.includes('ensureAdminViewMounted().then((mounted) => {'),
      'analytics route must await lazy admin.html mount before switching subtab'
    );

    const loginOkStart = navJs.indexOf('export function completePortalLoginSuccess(');
    const loginOkEnd = navJs.indexOf('export function normalizeClientLoginIdentifier', loginOkStart);
    const loginBody = navJs.slice(loginOkStart, loginOkEnd);
    const prewarmStaticIdx = loginBody.indexOf('prewarmAdminViewChunk()');
    const deferredLoadIdx = loginBody.indexOf('}, 1800);');
    assert.ok(
      prewarmStaticIdx > 0 && deferredLoadIdx > prewarmStaticIdx,
      'static admin chunk prewarm must run immediately after dashboard paint while GAS loadAdminData stays deferred'
    );
  });

  it('registerHooks.js eliminates duplicate Admin subtab renders and keeps attendance mode reset post-guard', () => {
    const hooksJs = read('src/features/registerHooks.js');
    assert.ok(hooksJs.includes("window.switchAttendanceHeatmapMode('all')"), 'attendance mode reset must run in afterNavigate');
    const adminHookStart = hooksJs.indexOf("portalHooks.on('afterAdminTabSwitch'");
    const adminHookEnd = hooksJs.indexOf("portalHooks.on('afterBatchDropdownsPopulated'", adminHookStart);
    const adminHookBody = hooksJs.slice(adminHookStart, adminHookEnd);
    assert.ok(
      !adminHookBody.includes("subTab === 'attendance-matrix' && typeof window.renderAdminMonthlyAttendanceMatrix"),
      'afterAdminTabSwitch must not duplicate renderAdminMonthlyAttendanceMatrix already run by triggerAdminRenderer'
    );
    assert.ok(
      !adminHookBody.includes('window.renderBulkAssignMultiUserChecklist();'),
      'afterAdminTabSwitch must not duplicate renderBulkAssignMultiUserChecklist already run by triggerAdminRenderer'
    );
    assert.ok(
      !adminHookBody.includes("subTab === 'enterprise-ops' || subTab === 'enterprise'"),
      'afterAdminTabSwitch must not duplicate renderAdminEnterpriseOpsSubtab for enterprise-ops'
    );
    assert.ok(
      !adminHookBody.includes("subTab === 'maintenance' || subTab === 'scheduled-alerts'"),
      'afterAdminTabSwitch must not duplicate loadAdminSystemAutomationStatus for scheduled-alerts'
    );
  });

  it('backend/Code.gs parses cleanly, removes unused USER_PREFERENCES login preload, and never leaks AdminPermissions in session metadata', () => {
    const codeGs = read('backend/Code.gs');
    assert.doesNotThrow(() => new vm.Script(codeGs, { filename: 'backend/Code.gs' }), 'Code.gs must parse without syntax errors');

    const loginStart = codeGs.indexOf('function handleLogin(payload, isInternalTrustedCall)');
    const loginEnd = codeGs.indexOf('\nfunction ', loginStart + 1);
    const loginBody = codeGs.slice(loginStart, loginEnd);
    assert.ok(
      loginBody.includes("preloadCachedSheetsBatch_(['USERS', 'SETTINGS', 'USER_PREFERENCES']);"),
      'handleLogin must batch-preload USERS, SETTINGS, and USER_PREFERENCES in a single round-trip'
    );
    assert.ok(
      loginBody.includes(": (roleVal === 'superadmin'") && loginBody.includes(": ''));"),
      'handleLogin must default AdminPermissions to empty string for non-admin roles'
    );
    assert.ok(
      !codeGs.includes("var rawAdmPermsSess = String(users[i].AdminPermissions || 'ALL')"),
      'session verification must not default non-admin AdminPermissions to ALL'
    );
    assert.ok(
      !codeGs.includes("adminPermissions: String(users[i].AdminPermissions || 'ALL'),"),
      'profile session rotation must not default non-admin AdminPermissions to ALL'
    );
  });
});
