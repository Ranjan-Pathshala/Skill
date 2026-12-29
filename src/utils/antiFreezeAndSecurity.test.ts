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
  isNonLockingFloatingOverlayId,
  isSafeOverlayAssetUrl,
  readMemoizedJsonStorage,
  sanitizeFastCacheValue,
  sanitizeMaterialForStorage,
  shouldMarkGasProxyUnavailable,
  shouldNotifyNewBuildId,
  shouldRetryFailedApiRequest,
  shouldShowBackendHealthBanner,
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
  assert.ok(elapsed < 250, `compact signature took ${elapsed.toFixed(1)}ms (expected <250ms)`);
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
  const body = codeGs.slice(fnIdx, fnIdx + 4500);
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
  assert.ok(
    mediaSrc.includes('isLiveTestCardPassageLoading') && mediaSrc.includes('data-rp-lt-loading-btn="1"'),
    'Live Test cards must gate Start buttons behind disabled Loading passage state until ready'
  );
});

test('isLiveTestCardPassageLoading keeps Start button disabled until material and metadata are ready', async () => {
  const { isLiveTestCardPassageLoading } = await import('./loadingStability.ts');
  // Unhydrated material must always be loading regardless of portal loading flag
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'audio', isMaterialReady: false, isPortalDataLoading: false, wordCount: 0 }),
    true
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'cbttest', isMaterialReady: false, isPortalDataLoading: true, questionCount: 0 }),
    true
  );
  // While portal data is still loading and counts are 0, keep button disabled
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'audio', isMaterialReady: true, isPortalDataLoading: true, wordCount: 0, strokeCount: 0 }),
    true
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'pitman', isMaterialReady: true, isPortalDataLoading: true, wordCount: 0, strokeCount: 0 }),
    true
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'typingtest', isMaterialReady: true, isPortalDataLoading: true, wordCount: 0, strokeCount: 0 }),
    true
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'cbttest', isMaterialReady: true, isPortalDataLoading: true, questionCount: 0 }),
    true
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'combined', isMaterialReady: true, isPortalDataLoading: true, wordCount: 0, questionCount: 0 }),
    true
  );
  // Once counts or portal data settle with hydrated material, enable Start button
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'audio', isMaterialReady: true, isPortalDataLoading: true, wordCount: 400 }),
    false
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'typingtest', isMaterialReady: true, isPortalDataLoading: true, strokeCount: 1750 }),
    false
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'cbttest', isMaterialReady: true, isPortalDataLoading: true, questionCount: 50 }),
    false
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'combined', isMaterialReady: true, isPortalDataLoading: true, wordCount: 800, questionCount: 0 }),
    false
  );
  assert.equal(
    isLiveTestCardPassageLoading({ category: 'audio', isMaterialReady: true, isPortalDataLoading: false, wordCount: 0 }),
    false
  );
});

test('shouldResetWeakVaultSyncedKeys never clears synced keys on empty vault (prevents 10s post-login freeze loop)', async () => {
  const { shouldResetWeakVaultSyncedKeys } = await import('./loadingStability.ts');
  assert.equal(shouldResetWeakVaultSyncedKeys(0, 20), false);
  assert.equal(shouldResetWeakVaultSyncedKeys(0, 1), false);
  assert.equal(shouldResetWeakVaultSyncedKeys(0, 0), false);
  assert.equal(shouldResetWeakVaultSyncedKeys(15, 20), false);
});

test('isNonLockingFloatingOverlayId exempts banners/toasts but still locks real modals', async () => {
  const { isNonLockingFloatingOverlayId } = await import('./loadingStability.ts');
  for (const id of [
    'global-loader',
    'center-toast',
    'global-live-test-reminder-toast',
    'rp-load-retry-banner',
    'rp-unsynced-test-retry-bar',
    'rp-exam-crash-recovery-banner',
    'pwa-install-banner',
    'bg-sync-status-pill',
    'top-sync-progress-bar',
    'shorthand-outline-hover-tooltip',
  ]) {
    assert.equal(isNonLockingFloatingOverlayId(id), true, `expected ${id} to be non-locking`);
  }
  for (const modalId of ['active-test-modal', 'reader-modal', 'pdf-reader-modal', 'result-modal', '']) {
    assert.equal(isNonLockingFloatingOverlayId(modalId), false, `expected ${modalId} NOT to be exempted`);
  }
});

test('post-login anti-freeze and compact dashboard payload regressions remain enforced', () => {
  const weakVaultSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/weakVaultAndPlanner.js'), 'utf8');
  assert.ok(
    weakVaultSrc.includes('shouldResetWeakVaultSyncedKeys'),
    'syncWeakVaultFromAudioAndPitmanHistory must guard syncedSet reset via shouldResetWeakVaultSyncedKeys'
  );
  assert.ok(
    weakVaultSrc.includes('FRAME_BUDGET_MS'),
    'syncWeakVaultFromAudioAndPitmanHistory must enforce per-tick wall-clock frame budget'
  );
  const trendFnStart = weakVaultSrc.indexOf('function renderDashboardWeeklyErrorTrendSummary');
  assert.ok(trendFnStart > 0);
  const trendFnBody = weakVaultSrc.slice(trendFnStart, trendFnStart + 2200);
  assert.ok(
    !trendFnBody.includes('seedWeakVaultFromHistoryOrMaterials('),
    'renderDashboardWeeklyErrorTrendSummary must stay read-only and never run synchronous weak-vault backfill'
  );

  const commSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  assert.ok(
    commSrc.includes('isNonLockingFloatingOverlayId'),
    'overlay scroll-lock monitor must ignore non-locking floating banners/toasts'
  );

  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const projIdx = codeGs.indexOf('function projectLightweightHistoryRow(');
  assert.ok(projIdx > 0);
  const projBody = codeGs.slice(projIdx, projIdx + 1800);
  assert.ok(
    projBody.includes("k === 'UserTranscription'") && projBody.includes("k === 'ReferenceText'"),
    'projectLightweightHistoryRow must strip heavy transcript fields unconditionally'
  );
  const dashIdx = codeGs.indexOf('function handleGetDashboardData(');
  const pubIdx = codeGs.indexOf('function handleGetPublicStats(', dashIdx);
  assert.ok(dashIdx > 0 && pubIdx > dashIdx);
  const dashBody = codeGs.slice(dashIdx, pubIdx);
  assert.ok(
    dashBody.includes('RP_DASH_RESP_V1_') && dashBody.includes('return dashRespObj;'),
    'handleGetDashboardData must use versioned CacheService caching and return dashRespObj'
  );
});

test('single-source update check and debounced backend health banner prevent false alerts and scroll-locks', () => {
  // 1. Single build-id check predicate
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b1', hostname: 'ranjan-pathshala.github.io' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: '', remoteBuildId: 'b2', hostname: 'ranjan-pathshala.github.io' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: '', hostname: 'ranjan-pathshala.github.io' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b2', hostname: 'localhost' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b2', hostname: '127.0.0.1' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b2', hostname: 'ranjan-pathshala.github.io', isPreviewProxy: true }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b2', dismissedBuildId: 'b2', hostname: 'ranjan-pathshala.github.io' }), false);
  assert.equal(shouldNotifyNewBuildId({ activeBuildId: 'b1', remoteBuildId: 'b2', dismissedBuildId: 'b1', hostname: 'ranjan-pathshala.github.io' }), true);

  // 2. Debounced backend health banner predicate
  assert.equal(shouldShowBackendHealthBanner({ isOffline: true, consecutiveFailures: 5, action: 'getDashboardData' }), false);
  assert.equal(shouldShowBackendHealthBanner({ isCancelled: true, consecutiveFailures: 5, action: 'getDashboardData' }), false);
  assert.equal(shouldShowBackendHealthBanner({ isNavAborted: true, consecutiveFailures: 5, action: 'getDashboardData' }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'logActivity', consecutiveFailures: 5 }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'getPublicFooterStats', consecutiveFailures: 5 }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'verifySessionToken', consecutiveFailures: 5 }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'getDashboardData', consecutiveFailures: 1, isSilent: true }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'getDashboardData', consecutiveFailures: 1, isSilent: false, lastSuccessAtMs: 1000, nowMs: 10000 }), false);
  assert.equal(shouldShowBackendHealthBanner({ action: 'getDashboardData', consecutiveFailures: 2, isSilent: false }), true);

  // 3. Banners never trigger modal body scroll-lock
  assert.equal(isNonLockingFloatingOverlayId('rp-gas-health-banner'), true);
  assert.equal(isNonLockingFloatingOverlayId('rp-app-update-toast'), true);
  assert.equal(isNonLockingFloatingOverlayId('rp-session-renew-banner'), true);

  // 4. Duplicate DOM-signature update checker removed from main.ts, single rp-build-id meta present in index.html
  const mainTs = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const apiJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(!mainTs.includes('initOnlineAppUpdateChecker'), 'main.ts must not run duplicate DOM-asset update checker');
  assert.ok(indexHtml.includes('name="rp-build-id"'), 'index.html must include canonical rp-build-id meta tag');
  assert.ok(apiJs.includes('rp_dismissed_build_id_v1') && apiJs.includes('shouldNotifyNewBuildId'), 'apiAndCore.js must persist dismissed build IDs');
  assert.ok(apiJs.includes('shouldShowBackendHealthBanner'), 'apiAndCore.js must debounce backend health banner');
});
