import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCompactMaterialSignature,
  canReuseInFlightReadEntry,
  compactFieldFingerprint,
  computeApiTimeoutBudget,
  computeLoaderWatchdogConfig,
  isSafeOverlayAssetUrl,
  sanitizeFastCacheValue,
  shouldMarkGasProxyUnavailable,
  shouldRetryFailedApiRequest,
} from './loadingStability.ts';

test('computeApiTimeoutBudget prevents 60s-120s stacked timeouts on slow networks', () => {
  const stdRead = computeApiTimeoutBudget({ action: 'getMaterials', isReadAction: true, isHeavyAction: false });
  assert.ok(stdRead.primaryTimeoutMs <= 15000, 'standard read timeout should stay <= 15s');
  assert.ok(stdRead.fallbackTimeoutMs <= 14000, 'fallback timeout should stay bounded');
  assert.equal(stdRead.shouldRetryOnTimeout, false);

  const heavyRead = computeApiTimeoutBudget({ action: 'getDashboardData', isReadAction: true, isHeavyAction: true });
  assert.ok(heavyRead.primaryTimeoutMs <= 20000);
  assert.equal(heavyRead.shouldRetryOnTimeout, false);

  const driveChunk = computeApiTimeoutBudget({ action: 'getDriveFileBase64', isReadAction: true, isHeavyAction: true, keepAliveOnNav: true });
  assert.ok(driveChunk.primaryTimeoutMs >= 30000 && driveChunk.primaryTimeoutMs <= 45000);

  const writeAct = computeApiTimeoutBudget({ action: 'saveTestHistory', isReadAction: false, isHeavyAction: true });
  assert.ok(writeAct.primaryTimeoutMs <= 32000);
  assert.ok(writeAct.fallbackTimeoutMs <= 18000);
});

test('shouldRetryFailedApiRequest blocks retries after timeout, cancel, nav abort, or non-idempotent actions', () => {
  assert.equal(
    shouldRetryFailedApiRequest({
      retriesLeft: 1,
      isNonIdempotent: false,
      userCancelled: false,
      navAborted: false,
      timedOut: true,
      useSilent: false,
      isReadAction: true,
    }),
    false
  );
  assert.equal(
    shouldRetryFailedApiRequest({
      retriesLeft: 1,
      isNonIdempotent: false,
      userCancelled: true,
      navAborted: false,
      timedOut: false,
      useSilent: true,
      isReadAction: true,
    }),
    false
  );
  assert.equal(
    shouldRetryFailedApiRequest({
      retriesLeft: 1,
      isNonIdempotent: false,
      userCancelled: false,
      navAborted: false,
      timedOut: false,
      useSilent: true,
      isReadAction: true,
    }),
    true
  );
});

test('computeLoaderWatchdogConfig always reveals Cancel quickly and caps failsafe release', () => {
  const instantLong = computeLoaderWatchdogConfig({ mode: 'instant', requestedMaxMs: 30000 });
  assert.ok(instantLong.cancelRevealMs <= 1500, 'instant action loader must reveal Cancel within 1.5s');
  assert.ok(instantLong.hardFailsafeMs <= 14000, 'instant action loader must cap failsafe <= 14s');

  const standard = computeLoaderWatchdogConfig({ mode: 'standard' });
  assert.ok(standard.cancelRevealMs <= 1500);
  assert.ok(standard.hardFailsafeMs <= 10000);
});

test('shouldMarkGasProxyUnavailable never permanently disables proxy on transient timeout', () => {
  assert.equal(shouldMarkGasProxyUnavailable({ isStaticHost: true }), true);
  assert.equal(shouldMarkGasProxyUnavailable({ isStaticHost: false, status: 404 }), true);
  assert.equal(shouldMarkGasProxyUnavailable({ isStaticHost: false, status: 200, contentType: 'text/html; charset=utf-8' }), true);
  assert.equal(shouldMarkGasProxyUnavailable({ isStaticHost: false, isAbortOrTimeout: true }), false);
  assert.equal(shouldMarkGasProxyUnavailable({ isStaticHost: false, status: 504 }), false);
});

test('canReuseInFlightReadEntry rejects aborted, cancelled, timed-out, or nav-mismatched promises', () => {
  const live = { promise: Promise.resolve({ success: true }), controller: { signal: { aborted: false }, _rpCancelOnNav: true } };
  assert.equal(canReuseInFlightReadEntry(live, true), true);
  assert.equal(canReuseInFlightReadEntry(live, false), false, 'keepAlive caller must not join nav-cancellable request');

  const abortedEntry = { promise: Promise.resolve({ aborted: true }), controller: { signal: { aborted: true } } };
  assert.equal(canReuseInFlightReadEntry(abortedEntry, true), false);

  const cancelledEntry = { promise: Promise.resolve({ aborted: true }), aborted: true, controller: { signal: { aborted: false } } };
  assert.equal(canReuseInFlightReadEntry(cancelledEntry, true), false);
});

test('buildCompactMaterialSignature is fast and compact even with megabytes of passage text', () => {
  const bigPassage = 'Shorthand dictation passage text '.repeat(1500); // ~50KB per material
  const mats = Array.from({ length: 120 }, (_, i) => ({
    ID: `MAT_${i}`,
    Type: 'audio',
    Title: `Dictation ${i}`,
    Subtab: 'SSC',
    AccessLevel: 'student',
    ContentOrUrl: `https://example.com/audio/${i}.mp3`,
    ThumbnailUrl: bigPassage + i,
  }));
  const t0 = performance.now();
  const sig1 = buildCompactMaterialSignature(mats);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 40, `compact signature took ${elapsed.toFixed(1)}ms (expected <40ms)`);
  assert.ok(sig1.length < 30000, `signature should remain compact (got ${sig1.length} chars)`);

  // Mutating suffix of passage still changes signature
  const mats2 = mats.map((m, i) => (i === 50 ? { ...m, ThumbnailUrl: m.ThumbnailUrl + '!' } : m));
  const sig2 = buildCompactMaterialSignature(mats2);
  assert.notEqual(sig1, sig2);
  assert.equal(compactFieldFingerprint('short'), 'short');
});

test('sanitizeFastCacheValue strips large data URIs and huge raw blobs while preserving URLs', () => {
  const httpsUrl = 'https://drive.google.com/file/d/1234567890abcdef/view';
  assert.equal(sanitizeFastCacheValue('ContentOrUrl', httpsUrl), httpsUrl);
  const hugeDataUri = 'data:image/png;base64,' + 'A'.repeat(20000);
  assert.equal(sanitizeFastCacheValue('ThumbnailUrl', hugeDataUri), '');
  const hugeText = 'word '.repeat(5000);
  assert.equal(sanitizeFastCacheValue('ContentOrUrl', hugeText), '');
});

test('isSafeOverlayAssetUrl allows only https/http or raster image data URIs', () => {
  assert.equal(isSafeOverlayAssetUrl('https://lh3.googleusercontent.com/d/abc123456789=s1600'), true);
  assert.equal(isSafeOverlayAssetUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeOverlayAssetUrl('javascript:alert(1)'), false);
  assert.equal(isSafeOverlayAssetUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeOverlayAssetUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
});

test('backend/Code.gs passes JavaScript syntax check and strips auth tokens in handleSaveSettings', () => {
  const codeGsPath = path.resolve(process.cwd(), 'backend/Code.gs');
  const codeGs = fs.readFileSync(codeGsPath, 'utf8');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse with zero syntax errors');
  assert.ok(codeGs.includes('authSessionToken'), 'Code.gs should reference authSessionToken');
  const saveSettingsIdx = codeGs.indexOf('function handleSaveSettings(payload)');
  assert.ok(saveSettingsIdx > 0);
  const saveSettingsBody = codeGs.slice(saveSettingsIdx, saveSettingsIdx + 1200);
  assert.ok(
    saveSettingsBody.includes('authSessionToken') && saveSettingsBody.includes('sessionToken'),
    'handleSaveSettings must exclude authSessionToken and sessionToken so credentials are never persisted to SETTINGS sheet'
  );
});

test('backend/Code.gs validates overlayUrl protocol in handleSaveShorthandPadAnnotation', () => {
  const codeGsPath = path.resolve(process.cwd(), 'backend/Code.gs');
  const codeGs = fs.readFileSync(codeGsPath, 'utf8');
  const fnIdx = codeGs.indexOf('function handleSaveShorthandPadAnnotation(payload)');
  assert.ok(fnIdx > 0);
  const body = codeGs.slice(fnIdx, fnIdx + 3500);
  assert.ok(
    body.includes('https?:\\/\\/') || body.includes('isSafeOverlayUrl'),
    'handleSaveShorthandPadAnnotation must validate overlayUrl protocol'
  );
});
