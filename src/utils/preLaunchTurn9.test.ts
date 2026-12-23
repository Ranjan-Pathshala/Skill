import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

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

test('Turn 9 security: sanitizeAdminContactsForCaller_ strips mobile for non-staff callers', () => {
  const codeGs = read('backend/Code.gs');
  const fnSrc = extractFunctionFromSource(codeGs, 'sanitizeAdminContactsForCaller_');
  const ctx: Record<string, any> = {};
  vm.runInNewContext(fnSrc, ctx);
  const sample = [
    { userId: 'U1', name: 'Director', role: 'superadmin', email: 'a@b.com', mobile: '9876543210' },
    { userId: 'U2', name: 'Monitor', role: 'monitor', email: 'm@b.com', mobile: '9123456789' },
  ];

  const guestOut = ctx.sanitizeAdminContactsForCaller_(sample, false);
  assert.equal(guestOut.length, 2);
  assert.equal(guestOut[0].mobile, '');
  assert.equal(guestOut[1].mobile, '');
  assert.equal(guestOut[0].email, 'a@b.com');
  assert.equal(sample[0].mobile, '9876543210', 'must not mutate original contact objects');

  const staffOut = ctx.sanitizeAdminContactsForCaller_(sample, true);
  assert.equal(staffOut[0].mobile, '9876543210');
  assert.equal(staffOut[1].mobile, '9123456789');
});

test('Turn 9 security: sanitizeTelegramConfigForCaller_ hides chatId and restricts paid batchChannels', () => {
  const codeGs = read('backend/Code.gs');
  const fnSrc = extractFunctionFromSource(codeGs, 'sanitizeTelegramConfigForCaller_');
  const ctx: Record<string, any> = {};
  vm.runInNewContext(fnSrc, ctx);

  const tgCfg = {
    hasBotToken: true,
    chatId: '-1001234567890',
    channelLink: 'https://t.me/publicchannel',
    enabled: true,
    batchChannels: [
      { id: '1', batchName: 'SSC-Paid-2026', channelLink: 'https://t.me/paid1', chatId: '-100999', enabled: true },
      { id: '2', batchName: 'Court-Paid', channelLink: 'https://t.me/paid2', chatId: '-100888', enabled: true },
      { id: '3', batchName: 'RP-Trail', channelLink: 'https://t.me/trial', chatId: '-100777', enabled: true },
      { id: '4', batchName: 'SSC-Paid-2026', channelLink: 'https://t.me/disabled', chatId: '-100666', enabled: false },
    ],
  };

  const guestOut = ctx.sanitizeTelegramConfigForCaller_(tgCfg, false, []);
  assert.equal(guestOut.chatId, '');
  assert.deepEqual(JSON.parse(JSON.stringify(guestOut.batchChannels)), []);

  const studentOut = ctx.sanitizeTelegramConfigForCaller_(tgCfg, false, ['ssc-paid-2026']);
  assert.equal(studentOut.chatId, '');
  assert.equal(studentOut.batchChannels.length, 2);
  assert.deepEqual(
    JSON.parse(JSON.stringify(studentOut.batchChannels.map((c: any) => c.batchName))),
    ['SSC-Paid-2026', 'RP-Trail']
  );
  assert.ok(studentOut.batchChannels.every((c: any) => c.chatId === ''), 'per-channel chatId must be stripped');

  const staffOut = ctx.sanitizeTelegramConfigForCaller_(tgCfg, true, []);
  assert.equal(staffOut.chatId, '-1001234567890');
  assert.equal(staffOut.batchChannels.length, 4);
});

test('Turn 9 security: public stats, dashboard (_lt3), and getHelpContacts enforce sanitization and prevent batch spoofing', () => {
  const codeGs = read('backend/Code.gs');
  assert.ok(codeGs.includes("_lt3'"), 'handleGetDashboardData cache key must be bumped to _lt3');

  const dashSrc = extractFunctionFromSource(codeGs, 'handleGetDashboardData');
  assert.ok(dashSrc.includes('sanitizeAdminContactsForCaller_(adminContacts, isStaffCaller)'));
  assert.ok(dashSrc.includes('sanitizeTelegramConfigForCaller_(telegramConfig, isStaffCaller, callerBatchesForMonLower)'));

  const pubSrc = extractFunctionFromSource(codeGs, 'handleGetPublicStats');
  assert.ok(pubSrc.includes('RP_PUBLIC_STATS_V1_'), 'preserve RP_PUBLIC_STATS_V1_ cache key');
  assert.ok(
    pubSrc.includes('sanitizeAdminContactsForCaller_(cachedPubObj.adminContacts, false)'),
    'cached public stats must sanitize adminContacts'
  );
  assert.ok(
    pubSrc.includes('sanitizeTelegramConfigForCaller_(cachedPubObj.telegramConfig, false, [])'),
    'cached public stats must sanitize telegramConfig'
  );
  assert.ok(
    pubSrc.includes('sanitizeAdminContactsForCaller_(buildAdminContactsFromUsersList(usersList), false)'),
    'fresh public stats must sanitize adminContacts'
  );
  assert.ok(
    pubSrc.includes('sanitizeTelegramConfigForCaller_(parseTelegramConfigSettings(settings), false, [])'),
    'fresh public stats must sanitize telegramConfig'
  );

  const helpSrc = extractFunctionFromSource(codeGs, 'handleGetHelpContacts');
  assert.ok(
    helpSrc.includes('payload && payload._verifiedUserId'),
    'handleGetHelpContacts must rely strictly on _verifiedUserId'
  );
  assert.ok(
    !helpSrc.includes('payload.userId || payload.authUserId'),
    'handleGetHelpContacts must not accept spoofable payload.userId or payload.authUserId'
  );
  assert.ok(
    helpSrc.includes('isAdminRequester && !reqBatchStr && payload && payload.userBatch'),
    'handleGetHelpContacts must only accept payload.userBatch fallback for verified admins'
  );
  assert.ok(helpSrc.includes('sanitizeAdminContactsForCaller_(adminContacts, isAdminRequester)'));
  assert.ok(helpSrc.includes("mCopy.mobile = '';"), 'handleGetHelpContacts must strip monitor mobile for non-admins');
});

test('Turn 9 performance: unified material snapshot eliminates redundant per-tab fetches and Admin reuses cache freshness', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  const apiJs = read('src/features/apiAndCore.js');
  const adminJs = read('src/features/adminPanel.js');

  assert.ok(dashJs.includes('export function markAllMaterialTabsLoadedFromSnapshot('));
  assert.ok(dashJs.includes('window.markAllMaterialTabsLoadedFromSnapshot = markAllMaterialTabsLoadedFromSnapshot'));
  assert.ok(dashJs.includes('_inFlightDashboardSyncPromise'));
  assert.ok(dashJs.includes('_dashboardDataLoadedAtMs'));
  assert.ok(dashJs.includes('120000'), 'keep 120000 fallback literal for legacy test compatibility');
  assert.ok(
    dashJs.includes('freshestCheckAt = Math.max(Number(tabState?.checkedAt || 0), unifiedDashAt)') ||
      dashJs.includes('Math.max(Number(tabState'),
    'loadMaterials must respect unified snapshot timestamp'
  );

  assert.ok(
    apiJs.includes('window.markAllMaterialTabsLoadedFromSnapshot('),
    'syncPortalDataInBackground must mark all material tabs loaded from unified snapshot'
  );
  assert.ok(
    adminJs.includes('window.markAllMaterialTabsLoadedFromSnapshot('),
    'loadAdminData must mark all material tabs loaded when refreshing unified materials'
  );
  assert.ok(
    adminJs.includes('_lastAdminDataLoadedAt = Math.max(_lastAdminDataLoadedAt'),
    'hydrateAdminDataFromFastCache must restore _lastAdminDataLoadedAt from savedAt'
  );
  assert.ok(
    adminJs.includes('adminCooldownMs'),
    'loadAdminData must apply adaptive normal/low-data cooldown'
  );
});
