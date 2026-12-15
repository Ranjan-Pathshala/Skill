import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCompactMaterialSignature,
  buildCompactSwrMaterialsPayload,
  buildCompactTypeMaterialsSignature,
  canReuseInFlightReadEntry,
  compactFieldFingerprint,
  computeApiTimeoutBudget,
  computeLoaderWatchdogConfig,
  invalidateMemoizedJsonStorage,
  isSafeOverlayAssetUrl,
  readMemoizedJsonStorage,
  sanitizeFastCacheValue,
  sanitizeMaterialForStorage,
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

test('sanitizeMaterialForStorage strips heavy CBT question blobs and huge passages while keeping URLs and metadata', () => {
  const cleaned = sanitizeMaterialForStorage({
    ID: 'CBT_1',
    Type: 'cbttest',
    Title: 'SSC Stenographer Full Mock 1',
    Subtab: 'Full Mocks',
    ContentOrUrl: 'https://drive.google.com/file/d/abc123/view',
    ThumbnailUrl: 'data:image/png;base64,' + 'A'.repeat(6000),
    Questions: [{ q: 'Q1', opts: ['A', 'B'] }],
    CbtQuestions: [{ q: 'Q2' }],
    ExtraMetaJson: JSON.stringify({ passage: 'Long passage '.repeat(400) }),
  });
  assert.ok(cleaned);
  assert.equal(cleaned.ID, 'CBT_1');
  assert.equal(cleaned.Title, 'SSC Stenographer Full Mock 1');
  assert.equal(cleaned.ContentOrUrl, 'https://drive.google.com/file/d/abc123/view');
  assert.equal(cleaned.ThumbnailUrl, '');
  assert.equal(cleaned.ExtraMetaJson, '');
  assert.equal('Questions' in cleaned, false);
  assert.equal('CbtQuestions' in cleaned, false);
});

test('buildCompactSwrMaterialsPayload stays within byte budget even for 100 heavy materials', () => {
  const heavyMaterials = Array.from({ length: 100 }, (_, i) => ({
    ID: `MAT_${i}`,
    Type: i % 2 === 0 ? 'audio' : 'cbttest',
    Title: `Heavy Material ${i}`,
    Subtab: 'SSC',
    ContentOrUrl: `https://example.com/file/${i}.mp3`,
    Passage: 'Dictation transcript word '.repeat(2000), // ~52KB each
    Questions: Array.from({ length: 40 }, (_, q) => ({ q: `Question ${q}`, options: ['A', 'B', 'C', 'D'] })),
  }));
  const payload = buildCompactSwrMaterialsPayload(heavyMaterials, [{ ID: 'S1', SubtabName: 'SSC', Type: 'audio' }], 180000);
  assert.ok(payload, 'compact SWR payload should be produced');
  assert.ok(payload.length <= 180000, `expected payload <= 180KB, got ${payload.length}`);
  const parsed = JSON.parse(payload);
  assert.equal(parsed.materials.length, 100);
  assert.equal(parsed.materials[0].ContentOrUrl, 'https://example.com/file/0.mp3');
  assert.equal(parsed.materials[0].Passage, '');
  assert.equal('Questions' in parsed.materials[0], false);
});

test('buildCompactTypeMaterialsSignature is fast, bounded, and detects mutations', () => {
  const mats = Array.from({ length: 200 }, (_, i) => ({
    ID: `W_${i}`,
    Type: i < 150 ? 'audio' : 'pdf',
    Title: `Audio ${i}`,
    Subtab: 'Daily',
    ContentOrUrl: `https://example.com/${i}.mp3`,
    ThumbnailUrl: 'Transcript '.repeat(500) + i,
  }));
  const subtabs = [{ ID: 'SUB1', Type: 'audio', SubtabName: 'Daily' }];
  const t0 = performance.now();
  const s1 = buildCompactTypeMaterialsSignature('audio', mats, subtabs);
  const dt = performance.now() - t0;
  assert.ok(dt < 30, `signature took ${dt.toFixed(1)}ms`);
  assert.ok(s1.startsWith('150::'));

  const matsChanged = mats.map((m, idx) => (idx === 10 ? { ...m, ThumbnailUrl: m.ThumbnailUrl + 'X' } : m));
  const s2 = buildCompactTypeMaterialsSignature('audio', matsChanged, subtabs);
  assert.notEqual(s1, s2);
});

test('readMemoizedJsonStorage caches parsed JSON when raw value is unchanged and updates on storage mutation', () => {
  const store = new Map<string, string>();
  const origWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    const key = 'rp_test_memo_key_v1';
    invalidateMemoizedJsonStorage(key);
    const empty1 = readMemoizedJsonStorage<Record<string, boolean>>(key, {});
    empty1.leaked = true;
    const empty2 = readMemoizedJsonStorage<Record<string, boolean>>(key, {});
    assert.equal(empty2.leaked, undefined, 'absent key must not cache mutable fallback object');

    store.set(key, JSON.stringify({ a: 1, b: true }));
    const v1 = readMemoizedJsonStorage<{ a: number; b: boolean }>(key, { a: 0, b: false });
    const v2 = readMemoizedJsonStorage<{ a: number; b: boolean }>(key, { a: 0, b: false });
    assert.strictEqual(v1, v2, 'identical raw localStorage string should return memoized object');
    assert.equal(v1.a, 1);

    store.set(key, JSON.stringify({ a: 2, b: false }));
    const v3 = readMemoizedJsonStorage<{ a: number; b: boolean }>(key, { a: 0, b: false });
    assert.notStrictEqual(v1, v3);
    assert.equal(v3.a, 2);

    invalidateMemoizedJsonStorage(key);
    const v4 = readMemoizedJsonStorage<{ a: number; b: boolean }>(key, { a: 0, b: false });
    assert.notStrictEqual(v3, v4);
    assert.equal(v4.a, 2);
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = origWindow;
    }
  }
});

test('anti-freeze architectural invariants hold across storage, loaders, and background DOM renders', () => {
  const storageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/core/storage.ts'), 'utf8');
  assert.ok(storageSrc.includes('steno_fast_cache_v3'), 'storage eviction must include steno_fast_cache_v3');
  assert.ok(storageSrc.includes('rp_admin_fast_cache_v1'), 'storage eviction must include rp_admin_fast_cache_v1');
  assert.ok(storageSrc.includes('rp_portal_mat_swr_v1_'), 'storage eviction must clear SWR material caches on quota pressure');

  const commSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  assert.ok(!commSrc.includes("'learning-typing-input'"), 'EXAM_INPUT_IDS must not wait forever on nonexistent learning-typing-input');
  assert.ok(commSrc.includes('ATT_PAGE_SIZE'), 'Attendance matrix must paginate large student rosters');

  const typingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.ok(
    typingSrc.includes("apiCall('getMaterials', { type: 'typingtest' }, true)"),
    'initTypingTestWizard must fetch typing materials silently without blocking #global-loader'
  );
  assert.ok(
    typingSrc.includes('_scheduleTranscriptCacheFlush'),
    'mergeHistoryTranscriptsPreservingCache must batch/defer transcript cache writes instead of O(N^2) synchronous writes'
  );

  const mediaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(
    mediaSrc.includes("apiCall('getShorthandPads', {}, true)"),
    'loadAdminShorthandPads must use silent=true since it has an inline loading state'
  );
  assert.ok(
    /apiCall\('getAdminLiveTestRanks',\s*\{[\s\S]*?\},\s*true\)/.test(mediaSrc),
    'loadAdminLiveTestRanks must use silent=true since it has an inline loading state'
  );
});
