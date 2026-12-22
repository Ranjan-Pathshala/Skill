import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function extractBraceBlock(source: string, signature: string): string {
  const start = source.indexOf(signature);
  assert.ok(start > -1, `Expected signature not found: ${signature}`);
  const openBrace = source.indexOf('{', start);
  assert.ok(openBrace > -1, `Opening brace not found for: ${signature}`);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let escaped = false;
  for (let i = openBrace; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && (inSingle || inDouble || inBacktick)) {
      escaped = true;
      continue;
    }
    if (!inDouble && !inBacktick && ch === "'" && source[i - 1] !== '\\') {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inBacktick && ch === '"' && source[i - 1] !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === '`' && source[i - 1] !== '\\') {
      inBacktick = !inBacktick;
      continue;
    }
    if (inSingle || inDouble || inBacktick) continue;
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed brace block for: ${signature}`);
}

test('server.ts isBatchAllowedByServerPerms handles rp-trial alias and MAT_BLOCKED on empty batches', () => {
  const serverTs = readWorkspaceFile('server.ts');
  const helperStart = serverTs.indexOf('const isBatchAllowedByServerPerms =');
  const helperEnd = serverTs.indexOf('const verifySessionWithGas =', helperStart);
  assert.ok(helperStart > -1 && helperEnd > helperStart);

  const cleanJsFn = serverTs
    .slice(helperStart, helperEnd)
    .replace(/:\s*string(\[\])?(\s*\|\s*'ALL')?/g, '')
    .replace(/:\s*boolean/g, '')
    .replace(/const isBatchAllowedByServerPerms =/, 'return');
  const isBatchAllowedByServerPerms = new Function(cleanJsFn)();

  assert.equal(isBatchAllowedByServerPerms('MAT_BATCHES=RP-Trail', 'rp-trial'), true);
  assert.equal(isBatchAllowedByServerPerms('MAT_BLOCKED=VIP_Batch', ''), false);
  assert.equal(isBatchAllowedByServerPerms('MAT_BLOCKED=VIP_Batch', '-'), false);
  assert.equal(isBatchAllowedByServerPerms('MAT_BLOCKED=VIP_Batch', 'SSC_Steno'), true);
  assert.equal(isBatchAllowedByServerPerms('MAT_BLOCKED=VIP_Batch', 'VIP_Batch'), false);

  assert.ok(serverTs.includes('Boolean(trendObj.isStaffOrMonitor)'));
  assert.ok(serverTs.includes('Boolean(cached.isStaffOrMonitor)'));
});

test('weakVaultAndPlanner.js: getWeakOutlinesVault is read-only & evaluateVoiceReadbackAgainstMaster supports Unicode + escapes HTML', () => {
  const weakJs = readWorkspaceFile('src/features/weakVaultAndPlanner.js');
  const getVaultFn = extractBraceBlock(weakJs, 'window.getWeakOutlinesVault = function()');
  assert.equal(getVaultFn.includes('localStorage.setItem'), false);
  assert.equal(getVaultFn.includes('syncUserCloudStateToBackend'), false);

  const voiceFn = extractBraceBlock(weakJs, 'window.evaluateVoiceReadbackAgainstMaster = function(');
  assert.ok(voiceFn.includes('\\p{L}'), 'Voice evaluation should preserve Unicode letters/matras for Hindi');
  assert.ok(voiceFn.includes('escapeHtml('), 'Voice evaluation must HTML-escape rendered tokens');
});

test('typingAndEvaluation.js: free-tier expiry, rp-trial alias, search filter, and Unicode PDF rasterization', () => {
  const typingJs = readWorkspaceFile('src/features/typingAndEvaluation.js');
  const freeTierFn = extractBraceBlock(typingJs, 'export function isUserFreeTierOnly(');
  assert.ok(freeTierFn.includes('rp-trial'), 'isUserFreeTierOnly should alias rp-trial');
  assert.ok(freeTierFn.includes('membershipValidUntil'), 'isUserFreeTierOnly should check membershipValidUntil expiry');

  const pdfFn = extractBraceBlock(typingJs, 'export async function generateDetailedScorecardPdfBase64(');
  assert.ok(pdfFn.includes('renderUnicodeLineOnPage'), 'PDF scorecard should rasterize non-ASCII Hindi lines via canvas');
  assert.ok(pdfFn.includes('isPngImg'), 'PDF scorecard should auto-detect PNG vs JPEG outlines');
  assert.equal(pdfFn.includes('.replace(/[^\\x20-\\x7E]/g'), false, 'PDF export must not strip Unicode text');
});

test('adminPanel.js & communityAndAnalytics.js: strict RBAC scopes, 17 subtabs, poll scoping, and feedback filters', () => {
  const adminJs = readWorkspaceFile('src/features/adminPanel.js');
  const effPermsFn = extractBraceBlock(adminJs, 'export function getEffectiveAdminRawPermissionsString(');
  assert.ok(effPermsFn.includes('if (!baseRaw && uid)'), 'Local saved upload perms must only apply when server baseRaw is empty');

  const allowedSubtabsFn = extractBraceBlock(adminJs, 'export function getAllowedAdminSubtabsForCurrentUser(');
  assert.equal(allowedSubtabsFn.includes("parsed.push('fees')"), false, 'Must not auto-escalate fees subtab');

  const openModalFn = extractBraceBlock(adminJs, 'export function openSuperadminPermissionsModal(');
  assert.ok(openModalFn.includes("'power-suite'"), 'Superadmin permissions modal must include power-suite');
  assert.ok(openModalFn.includes('17 Admin Panel Subtabs'));

  const fbFilterFn = extractBraceBlock(adminJs, 'export function getFilteredAdminFeedbackList(');
  assert.ok(fbFilterFn.includes('need help regarding site') && fbFilterFn.includes('bug'));

  const discDropdownIdx = adminJs.indexOf('admin-batch-discussion-batch-select');
  assert.ok(discDropdownIdx > -1);
  const discDropdownSlice = adminJs.slice(discDropdownIdx, discDropdownIdx + 1800);
  assert.equal(discDropdownSlice.includes('userMonitoredBatches.length > 0 ? userMonitoredBatches : batches'), false);

  const commJs = readWorkspaceFile('src/features/communityAndAnalytics.js');
  const pollPermFn = extractBraceBlock(commJs, 'window.canCurrentUserCreateBatchPoll = function(batchName)');
  const sandbox = {
    portalState: { currentUser: { userId: 'MON1', role: 'user' } },
    isUserMonitorForBatch: (_uid: string, batch: string) => batch === 'Batch Alpha',
    getUserMonitorBatchesList: () => ['Batch Alpha'],
    window: {} as Record<string, any>
  };
  vm.runInNewContext(pollPermFn, sandbox);
  assert.equal(sandbox.window.canCurrentUserCreateBatchPoll('Batch Alpha'), true);
  assert.equal(sandbox.window.canCurrentUserCreateBatchPoll('Batch Beta'), false);
  sandbox.portalState.currentUser = { userId: 'MON2', role: 'monitor' };
  assert.equal(sandbox.window.canCurrentUserCreateBatchPoll('Batch Beta'), false);
});

test('HTML templates: core-modals has power-suite & admin.html aligns feedback category filters', () => {
  const coreModalsHtml = readWorkspaceFile('src/templates/modals/core-modals.html');
  assert.ok(coreModalsHtml.includes('value="power-suite"'));
  assert.ok(coreModalsHtml.includes('17 Admin Subtabs'));

  const adminHtml = readWorkspaceFile('src/templates/views/admin.html');
  assert.ok(adminHtml.includes('value="Need Help Regarding Site"'));
  assert.ok(adminHtml.includes('value="Course / Dictation Material Request"'));
  assert.ok(adminHtml.includes('value="Exam / Evaluation Rule Query"'));
});

test('backend/Code.gs: masks WhatsApp webhookUrl, scopes monitor roster & restricted admin mutations/streams', () => {
  const codeGs = readWorkspaceFile('backend/Code.gs');

  const waFn = extractBraceBlock(codeGs, 'function handleGetWhatsAppGatewayConfig(payload)');
  assert.ok(waFn.includes("callerRoleLow === 'superadmin'") && waFn.includes("webhookUrl: isSuper ? (url || '') : ''"));

  const msgFn = extractBraceBlock(codeGs, 'function handleGetBatchGroupMessages(payload)');
  assert.equal(msgFn.includes("roleLower === 'instructor'"), false, 'Instructor should not get unfiltered private monitor access');

  ['function handleSaveInstituteBatches(payload)', 'function handleRenameInstituteBatch(payload)', 'function handleToggleBatchEnrollment(payload)', 'function handleGetAdminLiveTestRanks(payload)', 'function handleGetStreamRecord(payload)'].forEach((sig) => {
    const fnBody = extractBraceBlock(codeGs, sig);
    assert.ok(fnBody.includes('resolveCallerAdminScopeFromPayload_'), `${sig} must enforce resolveCallerAdminScopeFromPayload_`);
  });

  const initFn = extractBraceBlock(codeGs, 'function handleGetDashboardData(payload)');
  assert.ok(initFn.includes('callerMonitorBatchesMap'), 'Monitor student roster must be scoped to monitored batches');
});
