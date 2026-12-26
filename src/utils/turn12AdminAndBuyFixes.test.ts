import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_AND_ABOVE_ACTIONS,
  SUPERADMIN_ONLY_ACTIONS,
} from './rbac.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('RBAC: deleteMaterial, bulkDeleteMaterials, deleteBook, purgeExpiredMaterials are strictly superadmin-only', () => {
  for (const action of ['deleteMaterial', 'bulkDeleteMaterials', 'deleteBook', 'purgeExpiredMaterials']) {
    assert.ok(SUPERADMIN_ONLY_ACTIONS.has(action), `${action} must be in SUPERADMIN_ONLY_ACTIONS`);
    assert.ok(!ADMIN_AND_ABOVE_ACTIONS.has(action), `${action} must NOT be in ADMIN_AND_ABOVE_ACTIONS`);
  }
  assert.ok(ADMIN_AND_ABOVE_ACTIONS.has('bulkUpdateMaterials'), 'bulkUpdateMaterials must be in ADMIN_AND_ABOVE_ACTIONS');
  assert.ok(!SUPERADMIN_ONLY_ACTIONS.has('bulkUpdateMaterials'), 'bulkUpdateMaterials must NOT be superadmin-only');
});

test('Backend Code.gs: enforces superadmin-only delete, auto-delete strip, bulkUpdateMaterials, and catalogBatches', () => {
  const code = read('backend/Code.gs');

  // Extract ADMIN_ONLY_ACTIONS and SUPERADMIN_ONLY_ACTIONS blocks
  const adminBlockMatch = code.match(/var ADMIN_ONLY_ACTIONS\s*=\s*\{([\s\S]*?)\};/);
  const superBlockMatch = code.match(/var SUPERADMIN_ONLY_ACTIONS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(adminBlockMatch, 'ADMIN_ONLY_ACTIONS map must exist');
  assert.ok(superBlockMatch, 'SUPERADMIN_ONLY_ACTIONS map must exist');

  const adminBlock = adminBlockMatch[1];
  const superBlock = superBlockMatch[1];

  for (const act of ['deleteMaterial', 'bulkDeleteMaterials', 'deleteBook']) {
    assert.match(superBlock, new RegExp(`['"]${act}['"]\\s*:\\s*true`), `${act} must be in backend SUPERADMIN_ONLY_ACTIONS`);
    assert.doesNotMatch(adminBlock, new RegExp(`['"]${act}['"]\\s*:\\s*true`), `${act} must NOT be in backend ADMIN_ONLY_ACTIONS`);
  }
  assert.match(adminBlock, /['"]bulkUpdateMaterials['"]\s*:\s*true/, 'bulkUpdateMaterials must be in backend ADMIN_ONLY_ACTIONS');
  assert.match(code, /['"]bulkUpdateMaterials['"]\s*:\s*true[\s\S]*?case\s+'bulkUpdateMaterials'\s*:/, 'bulkUpdateMaterials must be wired in router switch');

  // Defense-in-depth callerRole guards in handlers
  for (const fnName of ['handleDeleteMaterial', 'handleBulkDeleteMaterials', 'handleDeleteBook']) {
    const fnIdx = code.indexOf(`function ${fnName}(`);
    assert.ok(fnIdx > -1, `${fnName} must exist`);
    const snippet = code.slice(fnIdx, fnIdx + 600);
    assert.match(snippet, /(callerRole|_verifiedRole[\s\S]{0,60})\s*!==\s*'superadmin'/, `${fnName} must verify caller role === 'superadmin'`);
  }

  // handleUpdateMaterial prevents superadmin access escalation & strips auto-delete for non-superadmins
  const updIdx = code.indexOf('function handleUpdateMaterial(');
  assert.ok(updIdx > -1, 'handleUpdateMaterial must exist');
  const updSnippet = code.slice(updIdx, updIdx + 5000);
  assert.match(updSnippet, /autoDeleteDays/, 'handleUpdateMaterial must handle autoDeleteDays restriction');
  assert.match(updSnippet, /superadmin_only|superadmin/, 'handleUpdateMaterial must block superadmin access level escalation');

  // handleBulkUpdateMaterials validates scope on existing and target batch
  const bulkIdx = code.indexOf('function handleBulkUpdateMaterials(');
  assert.ok(bulkIdx > -1, 'handleBulkUpdateMaterials must exist');
  const bulkSnippet = code.slice(bulkIdx, bulkIdx + 9000);
  assert.match(bulkSnippet, /checkServerAdminUploadScope/, 'handleBulkUpdateMaterials must verify upload scope');
  assert.match(bulkSnippet, /MATERIAL_BULK_UPDATE/, 'handleBulkUpdateMaterials must audit log updates');
  assert.match(bulkSnippet, /PdfDownloadable/, 'handleBulkUpdateMaterials must update dedicated PdfDownloadable column');
  assert.doesNotMatch(bulkSnippet, /ExtraMetaJson/, 'handleBulkUpdateMaterials must not write obsolete ExtraMetaJson column');

  // handleGetAdminData returns unfiltered catalogBatches alongside scoped instituteBatches
  const admDataIdx = code.indexOf('function handleGetAdminData(');
  assert.ok(admDataIdx > -1, 'handleGetAdminData must exist');
  const nextFnIdx = code.indexOf('\nfunction ', admDataIdx + 30);
  const admDataSnippet = code.slice(admDataIdx, nextFnIdx > -1 ? nextFnIdx : admDataIdx + 40000);
  assert.match(admDataSnippet, /var\s+catalogBatches\s*=\s*instituteBatches\.slice\(\)/, 'catalogBatches must be captured before restricted-admin filtering');
  assert.match(admDataSnippet, /catalogBatches\s*:\s*catalogBatches/, 'handleGetAdminData must return catalogBatches');
});

test('Frontend feesAndBilling.js: isolates catalogBatches from restricted-admin upload batches', () => {
  const fees = read('src/features/feesAndBilling.js');
  assert.match(fees, /function\s+_isCurrentCallerRestrictedAdmin\s*\(/, '_isCurrentCallerRestrictedAdmin helper must exist');
  assert.match(fees, /catalogBatches/, 'getAllAvailableFeeBatches must consult catalogBatches');
  assert.match(fees, /if\s*\(\s*!_isCurrentCallerRestrictedAdmin\(\)\s*\)\s*\{[\s\S]*?adminData\.instituteBatches|!_isCurrentCallerRestrictedAdmin\(\)\s*&&\s*portalState\.adminData/, 'fee config must not overwrite restricted adminData.instituteBatches');
});

test('Frontend adminPanel.js, bookStore.js, and admin.html: bulk edit controls, superadmin-only delete UI, and Assign to Batch fast loading', () => {
  const adminJs = read('src/features/adminPanel.js');
  const bookJs = read('src/features/bookStore.js');
  const adminHtml = read('src/templates/views/admin.html');
  const coreJs = read('src/features/apiAndCore.js');

  // Bulk edit controls exist outside delete drawer
  const delDrawerIdx = adminHtml.indexOf('id="admin-delete-materials-tools-drawer"');
  const bulkBarIdx = adminHtml.indexOf('id="admin-materials-bulk-bar"');
  const bulkEditRowIdx = adminHtml.indexOf('id="admin-materials-bulk-edit-row"');
  assert.ok(delDrawerIdx > -1 && bulkBarIdx > -1 && bulkEditRowIdx > -1, 'bulk edit bar and delete drawer must exist');
  assert.ok(bulkBarIdx < delDrawerIdx, 'admin-materials-bulk-bar must sit outside (above) the hidden delete drawer');
  for (const id of [
    'admin-mat-bulk-access',
    'admin-mat-bulk-subtab',
    'admin-mat-bulk-download',
    'admin-mat-bulk-batch',
    'admin-mat-bulk-batch-mode',
    'admin-mat-bulk-apply-btn',
  ]) {
    assert.match(adminHtml, new RegExp(`id="${id}"`), `admin.html must contain #${id}`);
  }
  assert.match(adminHtml, /applyBulkUpdateSelectedMaterials\(\)/, 'apply button must call applyBulkUpdateSelectedMaterials()');

  // adminPanel.js superadmin guards & catalog isolation & bulk assign fix
  assert.match(adminJs, /function\s+_isSuperAdminRoleNow\s*\(/, '_isSuperAdminRoleNow must exist');
  assert.match(adminJs, /populateAdminMaterialsBulkEditControls/, 'populateAdminMaterialsBulkEditControls must exist');
  assert.match(adminJs, /window\.applyBulkUpdateSelectedMaterials\s*=/, 'applyBulkUpdateSelectedMaterials must be exposed on window');
  assert.match(adminJs, /_hasLoadedAdminDataOnce/, 'renderBulkAssignMultiUserChecklist must check _hasLoadedAdminDataOnce');
  assert.match(adminJs, /_inFlightAdminDataPromise/, 'renderBulkAssignMultiUserChecklist must chain onto _inFlightAdminDataPromise');
  assert.match(adminJs, /admin-bulk-assign-target-batch-select/, 'populateAllBatchSelectDropdowns must populate bulk assign target batch select');
  assert.match(adminJs, /res\.catalogBatches/, 'loadAdminData must consume res.catalogBatches');

  // Verify applyAdminUploadScopeRestrictions has balanced braces around noticeEl and runs isSuperNow unconditionally
  const fnIdx = adminJs.indexOf('function applyAdminUploadScopeRestrictions(');
  assert.ok(fnIdx > -1, 'applyAdminUploadScopeRestrictions must exist');
  const scopeSnippet = adminJs.slice(fnIdx, adminJs.indexOf('export function applyAdminTabPermissions(', fnIdx));
  assert.match(scopeSnippet, /noticeEl\.innerHTML = '';\s*\}\s*\}\s*const isSuperNow = role === 'superadmin';/, 'isSuperNow controls must sit outside if (noticeEl)');

  // bookStore.js hides delete button & guards deleteAdminBook
  assert.match(bookJs, /deleteAdminBook/, 'deleteAdminBook must exist');
  const delBookIdx = bookJs.search(/function\s+deleteAdminBook\s*\(|deleteAdminBook\s*=/);
  assert.ok(delBookIdx > -1, 'deleteAdminBook definition must exist');
  const delBookSnippet = bookJs.slice(delBookIdx, delBookIdx + 700);
  assert.match(delBookSnippet, /superadmin/, 'deleteAdminBook must enforce superadmin check');

  // apiAndCore.js registers bulkUpdateMaterials
  assert.match(coreJs, /bulkUpdateMaterials/, 'apiAndCore.js must register bulkUpdateMaterials');
});
