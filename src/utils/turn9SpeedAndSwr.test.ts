import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { normalizeProxyCachePayload } from './performanceHelpers.ts';

const read = (rel: string): string => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

test('Turn 9: server pre-warms all 7 public catalog/config endpoints with extended SWR windows and scopes getLiveTests to user cache', () => {
  const server = read('server.ts');
  const warmIdx = server.indexOf('const PUBLIC_WARM_TARGETS');
  assert.ok(warmIdx > 0, 'PUBLIC_WARM_TARGETS should exist in server.ts');
  const warmBlock = server.slice(warmIdx, warmIdx + 650);
  for (const action of [
    'getPublicStats',
    'getEvaluationRules',
    'getFeeConfig',
    'getBooks',
    'getHelpContacts',
    'getBookBundleEmiConfig',
    'getMandatoryMobileVerificationSetting',
  ]) {
    assert.ok(warmBlock.includes(`action: '${action}'`), `PUBLIC_WARM_TARGETS must include ${action}`);
  }
  assert.ok(!warmBlock.includes("action: 'getLiveTests'"), 'auth-required getLiveTests must not be in PUBLIC_WARM_TARGETS');
  const pubStart = server.indexOf('const GAS_PUBLIC_CACHE_TTL_MS');
  const usrStart = server.indexOf('const GAS_USER_CACHE_TTL_MS');
  const privStart = server.indexOf('const GAS_USER_PRIVATE_MUTATIONS');
  assert.ok(!server.slice(pubStart, usrStart).includes('getLiveTests:'), 'getLiveTests must not be public-cached');
  assert.ok(server.slice(usrStart, privStart).includes('getLiveTests:'), 'getLiveTests must be user-scoped cached');
  assert.match(server, /sanitizeGasProxyResponseText\(reqBody, rawText\)/);
  assert.match(server, /warmPublicCatalogCaches\(gasUrl\)/);
  assert.match(server, /getEvaluationRules:\s*\{\s*ttlMs:\s*180000,\s*swrMs:\s*1800000\s*\}/);
  assert.match(server, /getDashboardData:\s*\{\s*ttlMs:\s*90000,\s*swrMs:\s*1800000\s*\}/);
  assert.match(server, /getMaterials:\s*\{\s*ttlMs:\s*180000,\s*swrMs:\s*1800000\s*\}/);
  assert.match(server, /getAdminData:\s*\{\s*ttlMs:\s*120000,\s*swrMs:\s*1800000\s*\}/);
});

test('Turn 9: client SWR background refresh updates _shortReadCache and strips internal flags', () => {
  const api = read('src/features/apiAndCore.js');
  assert.match(api, /export const SHORT_READ_CACHE_SWR_MS = 600000;/);
  assert.match(api, /export const SWR_READ_ACTIONS = \{/);
  assert.match(api, /const isSwrBgRefresh = Boolean\(payload && payload\._isSwrBgRefresh\);/);
  assert.match(api, /if \(cached && !isSwrBgRefresh\)/);
  assert.match(api, /if \(_shortReadCache\.size > 120\)/);

  // Must NOT pass _bypassCache: true on SWR background refreshes (that would disable cache write-back)
  const swrIdx = api.indexOf('const bgPayload = {');
  assert.ok(swrIdx > 0, 'SWR bgPayload block should exist');
  const swrSnippet = api.slice(swrIdx, swrIdx + 220);
  assert.ok(swrSnippet.includes('_isSwrBgRefresh: true'), 'SWR bgPayload must tag _isSwrBgRefresh');
  assert.ok(!swrSnippet.includes('_bypassCache'), 'SWR bgPayload must not set _bypassCache');
  assert.ok(swrSnippet.includes('_keepAliveOnNav: true'), 'SWR bgPayload should survive navigation');

  // buildReadCacheKey must ignore internal SWR/background flags so bg refresh updates the exact key
  const keyIdx = api.indexOf('export function buildReadCacheKey');
  const keyBlock = api.slice(keyIdx, keyIdx + 550);
  assert.ok(keyBlock.includes("'_isSwrBgRefresh'"), 'buildReadCacheKey must ignore _isSwrBgRefresh');
  assert.ok(keyBlock.includes("'_quietBackground'"), 'buildReadCacheKey must ignore _quietBackground');
  assert.ok(keyBlock.includes("'_keepAliveOnNav'"), 'buildReadCacheKey must ignore _keepAliveOnNav');
});

test('Turn 9: handleLoginSubmit skips redundant post-login fetchPublicFooterStats call', () => {
  const auth = read('src/features/authAndNavigation.js');
  const loginIdx = auth.indexOf('export async function handleLoginSubmit');
  assert.ok(loginIdx > 0, 'handleLoginSubmit should exist');
  const loginEnd = auth.indexOf('\nexport ', loginIdx + 30);
  const loginBody = auth.slice(loginIdx, loginEnd > loginIdx ? loginEnd : loginIdx + 4000);
  assert.ok(
    !loginBody.includes('fetchPublicFooterStats(true)'),
    'handleLoginSubmit must not trigger redundant fetchPublicFooterStats(true) competing with dashboard sync'
  );
});

test('Turn 9: normalizeProxyCachePayload strips _clientIp and internal flags so warmed cache keys match real requests', () => {
  const pubClean = normalizeProxyCachePayload(
    {
      _clientIp: '203.0.113.42',
      _isSwrBgRefresh: true,
      _quietBackground: true,
      _quietPrefetch: true,
      _keepAliveOnNav: true,
      authUserId: 'USR-1',
      includeInactive: false,
    },
    true
  );
  assert.deepEqual(pubClean, { includeInactive: false });

  const usrClean = normalizeProxyCachePayload(
    {
      _clientIp: '198.51.100.7',
      authSessionToken: 'tok_abc',
      authDeviceId: 'dev_1',
      batch: 'SSC',
    },
    false
  );
  assert.deepEqual(usrClean, { batch: 'SSC' });
});
