import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readText = (relPath: string): string =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

test('server.ts uses async brotli/gzip compression with in-flight deduplication for static assets', () => {
  const server = readText('server.ts');
  assert.ok(server.includes('brInFlight?: Promise<Buffer | undefined>'), 'should track in-flight brotli compression');
  assert.ok(server.includes('gzInFlight?: Promise<Buffer | undefined>'), 'should track in-flight gzip compression');
  assert.ok(server.includes('compressBrotliAsync(rawBuf)'), 'should compress static assets asynchronously with brotli');
  assert.ok(server.includes('compressGzipAsync(rawBuf)'), 'should compress static assets asynchronously with gzip');

  const staticIdx = server.indexOf('brInFlight?: Promise<Buffer | undefined>');
  const tail = server.slice(staticIdx, staticIdx + 4800);
  assert.ok(!tail.includes('brotliCompressSync'), 'static/index middleware must not block event loop with brotliCompressSync');
  assert.ok(!tail.includes('gzipSync'), 'static/index middleware must not block event loop with gzipSync');
});

test('backend/Code.gs parses cleanly, avoids eager CBT_QUESTIONS preload on dashboard boot, and caches sheets during identity propagation', () => {
  const codeGs = readText('backend/Code.gs');
  assert.doesNotThrow(() => {
    // Syntax-only parse check for Apps Script file
    new Function(codeGs);
  }, 'backend/Code.gs must have valid JavaScript syntax');

  const dashPreloadMatch = codeGs.match(/preloadCachedSheetsBatch_\(\[\s*'ANNOUNCEMENTS'[\s\S]*?\]\);/);
  assert.ok(dashPreloadMatch, 'handleGetDashboardData preloadCachedSheetsBatch_ block should exist');
  assert.ok(
    !dashPreloadMatch[0].includes("'CBT_QUESTIONS'"),
    'handleGetDashboardData should not unconditionally preload CBT_QUESTIONS'
  );

  assert.ok(codeGs.includes('var sheetCacheByName = {};'), 'propagateUserIdentityAcrossSheets_ should cache loaded sheets per name');
  assert.ok(codeGs.includes('sheetCacheByName[spec.sheetName] = cached;'), 'should store loaded sheet values in sheetCacheByName');
});

test('apiAndCore.js isolates corrupted localStorage JSON preferences and RAF-throttles resize padding sync', () => {
  const api = readText('src/features/apiAndCore.js');
  assert.ok(api.includes('const safeReadJsonPref = (key) =>'), 'buildCloudStateSnapshot should define safeReadJsonPref');
  assert.ok(api.includes("safeReadJsonPref('rp_audio_prefs_v1')"), 'audio prefs should use safeReadJsonPref');
  assert.ok(api.includes("safeReadJsonPref('rp_reading_preset_v1')"), 'reading preset should use safeReadJsonPref');
  assert.ok(api.includes("safeReadJsonPref('rp_daily_goal_v1')"), 'daily goal should use safeReadJsonPref');
  assert.ok(api.includes('let _rpTaskbarResizeRaf = 0;'), 'resize taskbar sync should be RAF-throttled');
});

test('global MutationObservers and periodic timers skip unnecessary DOM work', () => {
  const community = readText('src/features/communityAndAnalytics.js');
  assert.ok(community.includes('const LEAF_SKIP_TAGS = new Set('), 'modal scroll-lock observer should skip leaf tags');
  assert.ok(community.includes('LEAF_SKIP_TAGS.has(tgt.tagName)'), 'modal scroll-lock observer should check LEAF_SKIP_TAGS');
  assert.ok(
    /window\._rpFooterSyncIntervalId\s*=\s*setInterval\([\s\S]*?,\s*60000\)/.test(community),
    'footer sync interval should run every 60s instead of 30s'
  );

  const se2026 = readText('src/utils/studentEnhancements2026.js');
  assert.ok(se2026.includes('const skipLeaf = { SPAN: 1'), 'studentEnhancements2026 observer should skip leaf nodes');
  assert.ok(se2026.includes('!skipLeaf[n.tagName]'), 'studentEnhancements2026 observer should guard node checks with skipLeaf');

  const spe = readText('src/utils/studentPortalEnhancements.js');
  assert.ok(spe.includes('const skipLeaf = { SPAN: 1'), 'studentPortalEnhancements observer should skip leaf nodes');
  assert.ok(spe.includes('!skipLeaf[n.tagName]'), 'studentPortalEnhancements observer should guard node checks with skipLeaf');

  const media = readText('src/features/mediaAndDictation.js');
  assert.ok(
    /if\s*\(Array\.isArray\(list\)\s*&&\s*list\.length\s*>\s*0\)\s*\{\s*renderLiveTestsEverywhere\(\);/.test(media),
    '5s live test interval should skip renderLiveTestsEverywhere when scheduled list is empty'
  );
});

test('round-2 deep bug fixes: DRM keydown fast-path, pre-submit Escape cleanup, showcase resize guard, SW CDN cache isolation, server.ts sync inFlight dedupe & GAS removeSettingsKey', () => {
  const community = readText('src/features/communityAndAnalytics.js');
  assert.ok(
    community.includes('if (!mayBeBlockedShortcut) return;'),
    'DRM keydown listener must return early before DOM/getComputedStyle calls on normal keystrokes'
  );

  const typing = readText('src/features/typingAndEvaluation.js');
  const escIdx = typing.indexOf("if (ev.key === 'Escape')");
  assert.ok(escIdx > -1, 'pre-submit modal Escape handler should exist');
  const escBlock = typing.slice(escIdx, escIdx + 360);
  assert.ok(
    escBlock.includes("document.removeEventListener('keydown', keyGuard, true);"),
    'pre-submit modal Escape handler must remove capture-phase keyGuard listener'
  );

  const auth = readText('src/features/authAndNavigation.js');
  assert.ok(auth.includes('let _showcaseResizeRaf = 0;'), 'auth showcase resize listener should be RAF-throttled');
  assert.ok(
    auth.includes("if (!authView || authView.style.display === 'none') return;"),
    'auth showcase resize listener should skip work when #view-auth is hidden'
  );

  const sw = readText('public/sw.js');
  assert.ok(sw.includes('if (navTimeoutId !== null) clearTimeout(navTimeoutId);'), 'sw.js should clear navigation timeout after race resolves');
  assert.ok(
    sw.includes('isTrustedCdn\n          ? await cache.match(req)') || /isTrustedCdn\s*\?\s*await cache\.match\(req\)/.test(sw),
    'sw.js must not use ignoreSearch: true for trusted CDN URLs (prevents Google Fonts CSS collision)'
  );

  const server = readText('server.ts');
  assert.ok(
    server.includes('targetEntry.brInFlight = (async () => {'),
    'server.ts must assign brInFlight synchronously before awaiting disk read'
  );
  assert.ok(
    server.includes('targetEntry.gzInFlight = (async () => {'),
    'server.ts must assign gzInFlight synchronously before awaiting disk read'
  );

  const mainTs = readText('src/main.ts');
  assert.ok(mainTs.includes('const SKIP_LEAF = new Set('), 'initScrollRevealAnimations should hoist SKIP_LEAF outside callback');
  assert.ok(mainTs.includes('const SKIP_DATE_LEAF = new Set('), 'dateMo should hoist SKIP_DATE_LEAF outside callback');

  const codeGs = readText('backend/Code.gs');
  const remStart = codeGs.indexOf('function removeSettingsKey(keyName)');
  const remBody = codeGs.slice(remStart, remStart + 650);
  assert.ok(remBody.includes('var removedAny = false;'), 'removeSettingsKey should track deletion flag');
  assert.ok(remBody.includes('if (removedAny) {'), 'removeSettingsKey should invalidate cache once after loop');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
});

