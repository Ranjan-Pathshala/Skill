import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import {
  clearPortalUserStorage,
  hasActivePortalSession,
  hydratePortalUserFromStorage,
  persistPortalUser,
  PORTAL_USER_STORAGE_KEY,
  STATIC_SESSION_TOKEN_KEY,
  type StorageLike,
} from '../core/sessionStoragePolicy.ts';
import {
  dispatchDelegatedAction,
  getDelegatedActionCount,
  registerDelegatedActions,
} from '../core/delegatedEvents.ts';
import {
  getCanonicalDisplayRole,
  isUserBatchMonitor,
  resolveMonitoredBatchesForUser,
} from './batchMonitorRole.ts';
import {
  isMemberAllowedForMaterialBatch,
  shouldTriggerAntiScreenshotCurtain,
} from './permissions.ts';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const readText = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => {
      data.set(k, String(v));
    },
    removeItem: (k: string) => {
      data.delete(k);
    },
  };
}

function extractFunctionFromSource(source: string, fnName: string): string {
  const startIdx = source.indexOf(`function ${fnName}(`);
  assert.ok(startIdx >= 0, `${fnName} must exist in backend/Code.gs`);
  let depth = 0;
  let started = false;
  let endIdx = -1;
  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth === 0) {
        endIdx = i + 1;
        break;
      }
    }
  }
  assert.ok(endIdx > startIdx, `Could not extract ${fnName} body`);
  return source.slice(startIdx, endIdx);
}

function loadSanitizeBatchMonitorsFromCodeGs(): (
  monitorsMap: Record<string, unknown>,
  isStaffCaller: boolean,
  allowedBatchesLower: string[],
  callerUid: string,
  restrictedAdminScope?: { isRestricted: boolean; batches: string[] } | null,
) => Record<string, Array<Record<string, unknown>>> {
  const codeGs = readText('backend/Code.gs');
  const normSource = extractFunctionFromSource(codeGs, 'normalizeBatchMonitorsEntry');
  const sanitizeSource = extractFunctionFromSource(codeGs, 'sanitizeBatchMonitorsForCaller_');
  const maxMatch = codeGs.match(/var MAX_BATCH_MONITORS_PER_BATCH\s*=\s*(\d+)/);
  const maxMonitors = maxMatch ? Number(maxMatch[1]) : 10;
  const ctx = vm.createContext({
    String,
    Array,
    Object,
    Boolean,
    JSON,
    MAX_BATCH_MONITORS_PER_BATCH: maxMonitors,
    isBatchAllowedForRestrictedAdminServer_: (scope: { isRestricted?: boolean; batches?: string[] }, batchKey: string) =>
      !scope?.isRestricted || (scope.batches || []).includes(String(batchKey || '').trim().toLowerCase()),
    parseBatchList_: (raw: unknown) =>
      String(raw || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
  });
  vm.runInContext(`${normSource}\n${sanitizeSource}`, ctx);
  return ctx.sanitizeBatchMonitorsForCaller_ as ReturnType<typeof loadSanitizeBatchMonitorsFromCodeGs>;
}

test('Multi-role E2E: Visitor, User, Paid Member, Batch Monitor, Restricted Admin, and Superadmin isolation', () => {
  const sanitizeMonitors = loadSanitizeBatchMonitorsFromCodeGs();
  const sampleMonitors = {
    'SSC-2026': [{ userId: 'MON1', userName: 'Asha Monitor', email: 'asha@example.com', mobile: '9876543210' }],
    'RRB-2026': [{ userId: 'MON2', userName: 'Vikram Monitor', email: 'vikram@example.com', mobile: '9123456789' }],
  };

  // 1. Visitor (unauthenticated) — email & mobile masked as '-' for all batches
  assert.equal(hasActivePortalSession(null, { isStaticHost: false }), false);
  assert.equal(hasActivePortalSession({ userId: 'GUEST', _cookieSession: true }, { isStaticHost: false }), false);
  const visitorView = sanitizeMonitors(sampleMonitors, false, [], '');
  assert.equal(visitorView['SSC-2026'][0].email, '-', 'Visitor must not see SSC monitor email');
  assert.equal(visitorView['SSC-2026'][0].mobile, '-', 'Visitor must not see SSC monitor mobile');
  assert.equal(visitorView['RRB-2026'][0].email, '-', 'Visitor must not see RRB monitor email');
  assert.equal(visitorView['RRB-2026'][0].mobile, '-', 'Visitor must not see RRB monitor mobile');

  // 2. Regular User (entitled only to SSC-2026) — sees SSC contact, RRB masked
  const userObj = { userId: 'USR1', role: 'user', batch: 'SSC-2026' };
  assert.equal(getCanonicalDisplayRole(userObj, sampleMonitors), 'user');
  const userView = sanitizeMonitors(sampleMonitors, false, ['ssc-2026'], 'USR1');
  assert.equal(userView['SSC-2026'][0].email, 'asha@example.com');
  assert.equal(userView['SSC-2026'][0].mobile, '9876543210');
  assert.equal(userView['RRB-2026'][0].email, '-', 'User must not see unassigned batch monitor email');
  assert.equal(userView['RRB-2026'][0].mobile, '-', 'User must not see unassigned batch monitor mobile');
  assert.equal(
    shouldTriggerAntiScreenshotCurtain({ key: 'PrintScreen', keyCode: 44, userRole: 'user', activeView: 'dashboard' }).triggerCurtain,
    false,
  );

  // 3. Paid Member (all-access vs restricted fail-closed scopes)
  const memberAll = { userId: 'MEM1', role: 'member', batch: 'RP-Trail', isMemberAllAccess: true };
  assert.equal(getCanonicalDisplayRole(memberAll, sampleMonitors), 'member');
  assert.equal(
    isMemberAllowedForMaterialBatch(
      { role: 'member', batch: 'RP-Trail', memberAccessScope: 'ALL_EXISTING_ONLY' },
      'SSC-2026',
      null,
    ),
    false,
    'ALL_EXISTING_ONLY must fail closed without batchCreatedAt metadata',
  );
  assert.equal(
    isMemberAllowedForMaterialBatch(
      { role: 'member', batch: 'RP-Trail', memberAccessScope: 'CURRENT_AND_UPCOMING' },
      'SSC-2026',
      {},
    ),
    false,
    'CURRENT_AND_UPCOMING must fail closed without joinDate metadata',
  );

  // 4. Batch Monitor (assigned to SSC-2026 only — sees self/own batch contact, RRB masked)
  const monUser = { userId: 'MON1', role: 'user', batch: 'SSC-2026' };
  assert.equal(getCanonicalDisplayRole(monUser, sampleMonitors), 'monitor');
  assert.deepEqual(resolveMonitoredBatchesForUser(monUser, sampleMonitors), ['SSC-2026']);
  assert.equal(isUserBatchMonitor(monUser, sampleMonitors, 'SSC-2026'), true);
  assert.equal(isUserBatchMonitor(monUser, sampleMonitors, 'RRB-2026'), false);
  const monView = sanitizeMonitors(sampleMonitors, false, ['ssc-2026'], 'MON1');
  assert.equal(monView['SSC-2026'][0].email, 'asha@example.com');
  assert.equal(monView['RRB-2026'][0].email, '-');

  // 5. Restricted Admin (assigned to SSC-2026 only — RRB omitted completely)
  const adminUser = { userId: 'ADM1', role: 'admin', batch: 'SSC-2026' };
  assert.equal(getCanonicalDisplayRole(adminUser, sampleMonitors), 'admin');
  const restrictedView = sanitizeMonitors(sampleMonitors, true, [], 'ADM1', { isRestricted: true, batches: ['ssc-2026'] });
  assert.deepEqual(Object.keys(restrictedView), ['SSC-2026'], 'Restricted admin must only see assigned batch monitors');

  // 6. Superadmin (sees all batches with contact details)
  const superUser = { userId: 'SUP1', role: 'superadmin' };
  assert.equal(getCanonicalDisplayRole(superUser, sampleMonitors), 'superadmin');
  const superView = sanitizeMonitors(sampleMonitors, true, [], 'SUP1', null);
  assert.deepEqual(Object.keys(superView).sort(), ['RRB-2026', 'SSC-2026']);
  assert.equal(superView['RRB-2026'][0].email, 'vikram@example.com');
});

test('Cookie-first sessionStoragePolicy strips raw tokens on server-backed mode and persists static PWA tokens with expiry across task close', () => {
  // Server-backed mode
  const lsServer = createMemoryStorage();
  const ssServer = createMemoryStorage();
  persistPortalUser(
    { userId: 'U10', role: 'user', name: 'Test User', sessionToken: 'SECRET_TOK_1', token: 'SECRET_TOK_1' },
    { localStorage: lsServer, sessionStorage: ssServer, isStaticHost: false },
  );
  const savedServerRaw = lsServer.getItem(PORTAL_USER_STORAGE_KEY) || '';
  assert.ok(!savedServerRaw.includes('SECRET_TOK_1'), 'Raw session token must NOT be persisted in localStorage in server-backed mode');
  assert.equal(lsServer.getItem(STATIC_SESSION_TOKEN_KEY), null);
  assert.equal(ssServer.getItem(STATIC_SESSION_TOKEN_KEY), null);
  const hydratedServer = hydratePortalUserFromStorage({ localStorage: lsServer, sessionStorage: ssServer, isStaticHost: false });
  assert.equal(hydratedServer?._cookieSession, true);
  assert.equal(hydratedServer?.sessionToken, undefined);
  assert.equal(hasActivePortalSession(hydratedServer, { isStaticHost: false }), true);

  // Legacy migration: raw token already sitting in localStorage gets stripped immediately
  lsServer.setItem(PORTAL_USER_STORAGE_KEY, JSON.stringify({ userId: 'U10', role: 'admin', sessionToken: 'LEGACY_TOK' }));
  const migrated = hydratePortalUserFromStorage({ localStorage: lsServer, sessionStorage: ssServer, isStaticHost: false });
  assert.equal(migrated?.sessionToken, undefined);
  assert.ok(!(lsServer.getItem(PORTAL_USER_STORAGE_KEY) || '').includes('LEGACY_TOK'));

  // Static host mode (GitHub Pages / installed PWA): raw token stays OUT of steno_user JSON
  // and lives in a separate expiry envelope in localStorage so removing the app from Recent Tasks never logs the user out
  const lsStatic = createMemoryStorage();
  const ssStatic = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  persistPortalUser(
    { userId: 'U20', role: 'member', sessionToken: 'STATIC_PWA_TOK', token: 'STATIC_PWA_TOK' },
    { localStorage: lsStatic, sessionStorage: ssStatic, isStaticHost: true, nowMs: t0 },
  );
  assert.ok(!(lsStatic.getItem(PORTAL_USER_STORAGE_KEY) || '').includes('STATIC_PWA_TOK'), 'Static token must stay out of steno_user profile JSON');
  assert.equal(ssStatic.getItem(STATIC_SESSION_TOKEN_KEY), null, 'Persistent token should live in localStorage envelope when available');
  assert.ok((lsStatic.getItem(STATIC_SESSION_TOKEN_KEY) || '').includes('STATIC_PWA_TOK'));

  // Simulate OS wiping sessionStorage when user removes the PWA from Recent Tasks
  const ssAfterTaskSwipe = createMemoryStorage();
  const hydratedAfterSwipe = hydratePortalUserFromStorage({ localStorage: lsStatic, sessionStorage: ssAfterTaskSwipe, isStaticHost: true, nowMs: t0 + 60_000 });
  assert.equal(hydratedAfterSwipe?.sessionToken, 'STATIC_PWA_TOK');
  assert.equal(hasActivePortalSession(hydratedAfterSwipe, { isStaticHost: true }), true);

  // Expired static envelope is rejected and cleaned automatically
  const hydratedExpired = hydratePortalUserFromStorage({
    localStorage: lsStatic,
    sessionStorage: createMemoryStorage(),
    isStaticHost: true,
    nowMs: t0 + 31 * 24 * 60 * 60 * 1000,
  });
  assert.equal(hydratedExpired?.sessionToken, undefined);
  assert.equal(hasActivePortalSession(hydratedExpired, { isStaticHost: true }), false);
  assert.equal(lsStatic.getItem(STATIC_SESSION_TOKEN_KEY), null);

  // One-time migration from legacy sessionStorage plain token into persistent localStorage envelope
  const lsMig = createMemoryStorage();
  const ssMig = createMemoryStorage();
  lsMig.setItem(PORTAL_USER_STORAGE_KEY, JSON.stringify({ userId: 'U21', role: 'user' }));
  ssMig.setItem(STATIC_SESSION_TOKEN_KEY, 'LEGACY_SS_TOK');
  const hydratedMig = hydratePortalUserFromStorage({ localStorage: lsMig, sessionStorage: ssMig, isStaticHost: true, nowMs: t0 });
  assert.equal(hydratedMig?.sessionToken, 'LEGACY_SS_TOK');
  assert.ok((lsMig.getItem(STATIC_SESSION_TOKEN_KEY) || '').includes('LEGACY_SS_TOK'));
  assert.equal(ssMig.getItem(STATIC_SESSION_TOKEN_KEY), null);

  // Explicit logout clears both storages
  clearPortalUserStorage({ localStorage: lsMig, sessionStorage: ssMig, isStaticHost: true });
  assert.equal(lsMig.getItem(PORTAL_USER_STORAGE_KEY), null);
  assert.equal(lsMig.getItem(STATIC_SESSION_TOKEN_KEY), null);
  assert.equal(ssMig.getItem(STATIC_SESSION_TOKEN_KEY), null);
});

test('Public/auth shell uses external boot scripts, zero inline event handlers, zero eval delegation, and CSP Report-Only policy', () => {
  const indexHtml = readText('index.html');
  const shellHtml = readText('src/templates/shell.html');
  const authHtml = readText('src/templates/views/auth.html');
  const bootTheme = readText('public/boot-theme.js');
  const bootRecovery = readText('public/boot-recovery.js');
  const delegatedSrc = readText('src/core/delegatedEvents.ts');
  const serverTs = readText('server.ts');

  // Externalized boot scripts parse cleanly and index.html has zero inline scripts or onload= handlers
  assert.doesNotThrow(() => new Function(bootTheme), 'public/boot-theme.js must parse cleanly');
  assert.doesNotThrow(() => new Function(bootRecovery), 'public/boot-recovery.js must parse cleanly');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(indexHtml), 'index.html must contain zero inline <script> blocks');
  assert.ok(!/\bon[a-z]+\s*=/i.test(indexHtml), 'index.html must contain zero inline on*= handlers');
  assert.ok(!/\bon[a-z]+\s*=/i.test(shellHtml), 'shell.html must contain zero inline on*= handlers');
  assert.ok(!/\bon[a-z]+\s*=/i.test(authHtml), 'auth.html must contain zero inline on*= handlers');

  // Delegated event bridge contains zero eval / new Function
  assert.ok(!/\beval\s*\(/.test(delegatedSrc), 'delegatedEvents.ts must never use eval()');
  assert.ok(!/\bnew\s+Function\b/.test(delegatedSrc), 'delegatedEvents.ts must never use new Function()');

  let calledWith = '';
  registerDelegatedActions({
    'test-ping': (_el, _ev, a1, a2) => {
      calledWith = `${a1}:${a2}`;
    },
  });
  assert.ok(getDelegatedActionCount() >= 1);
  const ok = dispatchDelegatedAction('test-ping', {} as HTMLElement, new Event('click'), 'alpha', 'beta');
  assert.equal(ok, true);
  assert.equal(calledWith, 'alpha:beta');

  // Server emits CSP-Report-Only without unsafe-inline in script-src
  assert.ok(serverTs.includes('Content-Security-Policy-Report-Only'), 'server.ts must emit CSP-Report-Only');
  const roMatch = serverTs.match(/'Content-Security-Policy-Report-Only',\s*"([^"]+)"/);
  assert.ok(roMatch, 'CSP-Report-Only header value must exist');
  const scriptSrcMatch = roMatch[1].match(/script-src\s+([^;]+)/);
  assert.ok(scriptSrcMatch && !scriptSrcMatch[1].includes("'unsafe-inline'"), 'CSP-Report-Only script-src must exclude unsafe-inline');
});
