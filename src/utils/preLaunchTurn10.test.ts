import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

function extractFunctionFromSource(source: string, fnName: string): string {
  const marker = `function ${fnName}(`;
  const start = source.indexOf(marker);
  assert.ok(start !== -1, `Expected ${fnName} in source`);
  const braceStart = source.indexOf('{', start);
  assert.ok(braceStart !== -1, `Expected opening brace for ${fnName}`);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unclosed function body for ${fnName}`);
}

test('Turn 10 security: getLiveTestReminders restricted to admins and user-scoped handlers bind strictly to _verifiedUserId', () => {
  const codeGs = read('backend/Code.gs');

  const adminStart = codeGs.indexOf('var ADMIN_ONLY_ACTIONS = {');
  const superStart = codeGs.indexOf('var SUPERADMIN_ONLY_ACTIONS = {');
  const selfStart = codeGs.indexOf('var SELF_SCOPED_USER_ACTIONS = {');
  assert.ok(adminStart > 0 && superStart > adminStart && selfStart > superStart);

  const adminBlock = codeGs.slice(adminStart, superStart);
  const selfBlock = codeGs.slice(selfStart, codeGs.indexOf('};', selfStart));
  assert.ok(adminBlock.includes("'getLiveTestReminders': true"), 'getLiveTestReminders must be in ADMIN_ONLY_ACTIONS');
  assert.ok(!selfBlock.includes("'getLiveTestReminders': true"), 'getLiveTestReminders must not be in SELF_SCOPED_USER_ACTIONS');

  for (const fnName of ['handleSaveExamDraft', 'handleGetExamDraft', 'handleClearExamDraft']) {
    const fnSrc = extractFunctionFromSource(codeGs, fnName);
    assert.ok(!fnSrc.includes('payload.userId'), `${fnName} must not fall back to untrusted payload.userId`);
    assert.ok(fnSrc.includes('payload._verifiedUserId'), `${fnName} must bind strictly to _verifiedUserId`);
  }

  const parentSrc = extractFunctionFromSource(codeGs, 'handleSaveParentDetails');
  assert.ok(!parentSrc.includes('payload.userId'), 'handleSaveParentDetails must not fall back to untrusted payload.userId');
  assert.ok(parentSrc.includes('payload._verifiedUserId'), 'handleSaveParentDetails must bind strictly to _verifiedUserId');

  const goalSrc = extractFunctionFromSource(codeGs, 'handleGetDailyGoalProgress');
  assert.ok(
    goalSrc.includes('isAdminGoalCaller && payload.userId'),
    'handleGetDailyGoalProgress must only allow payload.userId override for verified admin/superadmin callers'
  );
  assert.ok(
    !goalSrc.includes('payload.userId || payload._verifiedUserId'),
    'handleGetDailyGoalProgress must never prefer untrusted payload.userId over _verifiedUserId'
  );
});

test('Turn 10 performance: tab switching eliminates noisy POSTs, stalls, and duplicate low-data fetches', () => {
  const apiJs = read('src/features/apiAndCore.js');
  const adminJs = read('src/features/adminPanel.js');
  const navJs = read('src/features/authAndNavigation.js');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const typingJs = read('src/features/typingAndEvaluation.js');
  const bookJs = read('src/features/bookStore.js');

  assert.ok(apiJs.includes('ADMIN_SUBTAB_SWITCH: true'), 'ADMIN_SUBTAB_SWITCH must stay local and never POST logActivity');
  assert.ok(apiJs.includes('SUBTAB_SWITCH: true'), 'SUBTAB_SWITCH must stay local and never POST logActivity');
  assert.ok(apiJs.includes('syncCooldownMs') && apiJs.includes('240000') && apiJs.includes('90000'), 'syncPortalDataInBackground must use adaptive low-data cooldown');

  assert.ok(adminJs.includes('_activeAdminSubtabToken'), 'switchAdminTab must defer renderer via rAF with rapid-switch cancellation token');

  assert.ok(navJs.includes('_lastMaintNavBadgesSig'), 'updateNavTabsMaintenanceBadges must memoize unchanged DOM badge scans');
  assert.ok(
    !navJs.includes("tabName === 'pitman' || tabName === 'audio'") && navJs.includes('if (!_isLowDataNav) prewarmPdfJs();'),
    'navigateTo must skip eager PDF.js prewarm on audio tab and low-data connections'
  );

  assert.ok(
    dashJs.includes('if (silent && _inFlightDashboardSyncPromise)'),
    'loadMaterials must not race duplicate getMaterials calls while unified dashboard sync is in flight'
  );
  assert.ok(dashJs.includes('fbCooldownMs') && dashJs.includes('300000'), 'loadUserFeedback must use adaptive low-data cooldown');
  assert.ok(typingJs.includes('historyCooldownMs') && typingJs.includes('300000'), 'loadTestHistory must use adaptive low-data cooldown');
  assert.ok(bookJs.includes('booksCooldownMs') && bookJs.includes('360000') && bookJs.includes('hasFeeCfgAlready'), 'BookStore must use adaptive cooldown and reuse loaded feeConfig');
});
