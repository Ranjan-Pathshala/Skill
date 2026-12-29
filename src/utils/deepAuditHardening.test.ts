import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { sanitizeUrlHref } from './htmlSafe.ts';
import { computeDiscountedFee, buildUpiPaymentUri } from './feeMath.ts';
import { computeWordDiff } from './evaluationEngine.ts';
import { parseCbtQuestionsPayload } from './cbtParser.ts';
import {
  PORTAL_USER_STORAGE_KEY,
  STATIC_SESSION_TOKEN_KEY,
  hasActivePortalSession,
  hydratePortalUserFromStorage,
  persistPortalUser,
} from '../core/sessionStoragePolicy.ts';

const read = (relPath: string): string => fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

test('sanitizeUrlHref blocks protocol-relative URLs and allows safe links', () => {
  assert.equal(sanitizeUrlHref('//evil.example/phish'), '');
  assert.equal(sanitizeUrlHref('   //evil.example/x'), '');
  assert.equal(sanitizeUrlHref('javascript:alert(1)'), '');
  assert.equal(sanitizeUrlHref('https://ranjanpathshala.github.io/'), 'https://ranjanpathshala.github.io/');
  assert.equal(sanitizeUrlHref('/books'), '/books');
  assert.equal(sanitizeUrlHref('#plans'), '#plans');
});

test('feeMath guards non-finite amounts/coupons and treats date-only coupon expiry as end-of-day UTC', () => {
  assert.equal(computeDiscountedFee(NaN, null).finalAmount, 0);
  assert.equal(
    computeDiscountedFee(1000, { code: 'BAD', type: 'flat', value: NaN, active: true }).finalAmount,
    1000,
  );
  assert.equal(
    computeDiscountedFee(1000, {
      code: 'PCT',
      type: 'percent',
      value: 50,
      maxDiscount: Infinity,
      active: true,
    }).finalAmount,
    500,
  );

  const dayCoupon = { code: 'DAYEND', type: 'flat' as const, value: 100, active: true, expiresAt: '2026-12-29' };
  assert.equal(computeDiscountedFee(1000, dayCoupon, Date.parse('2026-12-29T18:00:00Z')).appliedCode, 'DAYEND');
  assert.equal(computeDiscountedFee(1000, dayCoupon, Date.parse('2026-12-30T00:00:01Z')).appliedCode, null);

  const upiUri = buildUpiPaymentUri({ upiId: 'rp@upi', payeeName: 'RP Skill', amount: Infinity });
  assert.ok(upiUri.includes('am=0.00'), `Expected safe zero amount in URI, got: ${upiUri}`);
});

test('computeWordDiff handles huge inputs without RangeError OOM', () => {
  const bigA = Array(5500).fill('shorthand').join(' ');
  const bigB = Array(5500).fill('shorthand').join(' ');
  const diff = computeWordDiff(bigA, bigB);
  assert.ok(Array.isArray(diff) && diff.length === 5500);
});

test('cbtParser maps 5-option numeric answer key "5" to index 4', () => {
  const parsed = parseCbtQuestionsPayload([
    {
      question: 'Five-option MCQ test',
      options: ['A', 'B', 'C', 'D', 'E'],
      answer: '5',
    },
  ]);
  assert.equal(parsed.questions.length, 1);
  assert.equal(parsed.questions[0].correctIndex, 4);
});

test('hydratePortalUserFromStorage clears stale static profile when token envelope is expired', () => {
  const ls = createMemoryStorage();
  const ss = createMemoryStorage();
  const t0 = 1_700_000_000_000;
  persistPortalUser(
    { userId: 'STU_STAFF_1', role: 'user', name: 'Dual Role', sessionToken: 'TOK_OLD', token: 'TOK_OLD' },
    { localStorage: ls, sessionStorage: ss, isStaticHost: true, nowMs: t0 },
  );
  const expired = hydratePortalUserFromStorage({
    localStorage: ls,
    sessionStorage: createMemoryStorage(),
    isStaticHost: true,
    nowMs: t0 + 31 * 24 * 60 * 60 * 1000,
  });
  assert.equal(expired, null);
  assert.equal(hasActivePortalSession(expired, { isStaticHost: true }), false);
  assert.equal(ls.getItem(PORTAL_USER_STORAGE_KEY), null);
  assert.equal(ls.getItem(STATIC_SESSION_TOKEN_KEY), null);
});

test('server.ts enforces cookie user binding, cookie refresh, cross-user invalidation, /healthz, and graceful uncaughtException exit', () => {
  const serverTs = read('server.ts');
  assert.ok(serverTs.includes('cookieMatchesUser'), 'Cookie token must not mix with mismatched authUserId');
  assert.ok(serverTs.includes('syncPortalSessionCookieFromGas(req, res, forwardedBody, result.text);'));
  assert.ok(serverTs.includes('const CROSS_USER_AFFECTED_ACTIONS = new Set<string>('));
  assert.ok(serverTs.includes("app.get('/healthz'"));
  assert.ok(serverTs.includes('process.exit(1)'), 'uncaughtException must exit cleanly for restart');
  assert.ok(!serverTs.includes('serverEnvGasEndpointBroken = true'), 'Permanent env endpoint latch must stay removed');
  assert.ok(serverTs.includes("res.on('close'"), 'Range stream teardown must listen on res close');
});

test('backend/Code.gs scopes request dedup per user, uses constant-time token checks, and enforces device lock without bypass', () => {
  const codeGs = read('backend/Code.gs');
  assert.ok(codeGs.includes('dedupUserScope'), 'Request dedup cache keys must be scoped per user');
  assert.ok(codeGs.includes('timingSafeEqualStr_(expectedTok, token)'));
  assert.ok(codeGs.includes('timingSafeEqualStr_(validCached, token)'));
  assert.ok(
    codeGs.includes("expectedDev && expectedDev !== 'WEB-PRIMARY' && (!deviceId || expectedDev !== deviceId)"),
    'Fast-path device lock must reject missing deviceId when hardware lock is active',
  );
  assert.ok(
    codeGs.includes("cachedDev && cachedDev !== 'WEB-PRIMARY' && (!deviceId || cachedDev !== deviceId)"),
    'Fallback-path device lock must reject missing deviceId when hardware lock is active',
  );
});

test('frontend uses CSPRNG for generated passwords/fallback tokens, declares acorn explicitly, and guards hidden overlays', () => {
  const adminJs = read('src/features/adminPanel.js');
  const apiCore = read('src/features/apiAndCore.js');
  const pkg = JSON.parse(read('package.json')) as { devDependencies?: Record<string, string> };
  const coreModals = read('src/templates/modals/core-modals.html');
  const shell = read('src/templates/shell.html');
  const workflow = read('.github/workflows/deploy-pages.yml');
  const mainTs = read('src/main.ts');
  const redesignCss = read('src/styles/redesign-2026.css');

  assert.ok(adminJs.includes('crypto.getRandomValues'), 'Admin temp password generator must use CSPRNG');
  assert.ok(apiCore.includes('crypto.randomUUID') || apiCore.includes('crypto.getRandomValues'));
  assert.ok(pkg.devDependencies && pkg.devDependencies.acorn, 'acorn must be declared directly in devDependencies');
  assert.ok(workflow.includes('npm run check:safety') && workflow.includes('npm test') && workflow.includes('verify-deploy-readiness.mjs'));
  assert.ok(!coreModals.includes('id="session-termination-alert-modal" class="hidden" style="position:fixed; inset:0; z-index:999999; background:rgba(15, 23, 42, 0.82); backdrop-filter:blur(6px); display:flex;'));
  assert.ok(!coreModals.includes('id="existing-user-verify-modal" class="hidden" style="position:fixed; inset:0; z-index:99990; background:rgba(15, 23, 42, 0.78); backdrop-filter:blur(5px); display:flex;'));
  assert.ok(shell.includes('<i class="fa-solid fa-xmark" aria-hidden="true"></i> Cancel Request'));
  assert.ok(mainTs.includes('initGlobalModalEscapeAndFocusRestore'));
  assert.ok(redesignCss.includes('content-visibility: auto;'));
  assert.ok(redesignCss.includes('.banner-marquee-container'));
});
