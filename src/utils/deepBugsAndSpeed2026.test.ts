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
  assert.ok(mainTs.includes('const SKIP_LEAF = new Set('), 'unified observer should hoist SKIP_LEAF outside callback');
  assert.ok(mainTs.includes('const unifiedMo = new MutationObserver('), 'scroll reveal and date/autofill observers should be consolidated into unifiedMo');

  const codeGs = readText('backend/Code.gs');
  const remStart = codeGs.indexOf('function removeSettingsKey(keyName)');
  const remBody = codeGs.slice(remStart, remStart + 650);
  assert.ok(remBody.includes('var removedAny = false;'), 'removeSettingsKey should track deletion flag');
  assert.ok(remBody.includes('if (removedAny) {'), 'removeSettingsKey should invalidate cache once after loop');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');
});

test('GAS-only speed pass: 6h Evaluation Rules cache, separate unrestricted Admin snapshot cache, lazy Admin chunk prewarm & compressed PNG icons', () => {
  const codeGs = readText('backend/Code.gs');
  const evalStart = codeGs.indexOf('function handleGetEvaluationRules(payload)');
  const evalBody = codeGs.slice(evalStart, evalStart + 1400);
  assert.ok(
    evalBody.includes('cachePutChunked(rulesCache, rulesCacheKey, JSON.stringify(rulesMap), 21600)'),
    'handleGetEvaluationRules must cache rules for 6h (21600s) since saves invalidate cache immediately'
  );

  assert.ok(codeGs.includes('RP_ADMIN_DATA_SNAP_ADM_V3_'), 'unrestricted admin must have dedicated snapshot cache key');
  const admStart = codeGs.indexOf('function handleGetAdminData(payload)');
  const admHead = codeGs.slice(admStart, admStart + 2600);
  assert.ok(
    !admHead.includes("'DAILY_GOALS', 'EVALUATION_RULES', 'CBT_QUESTIONS', 'INSTITUTE_BATCHES'"),
    'handleGetAdminData must not unconditionally preload CBT_QUESTIONS'
  );
  assert.ok(
    admHead.includes("callerAdminRole === 'superadmin' ? 'RP_ADMIN_DATA_SNAP_V3_' : 'RP_ADMIN_DATA_SNAP_ADM_V3_'"),
    'superadmin and unrestricted admin must never share the same cached snapshot key'
  );

  const mountShell = readText('src/templates/mountShell.ts');
  assert.ok(mountShell.includes('export function prewarmAdminViewChunk()'), 'mountShell.ts must export prewarmAdminViewChunk');

  const api = readText('src/features/apiAndCore.js');
  assert.ok(api.includes('window.prewarmAdminViewChunk()'), 'apiAndCore.js must prewarm lazy admin chunk on idle');
  assert.ok(api.includes("ensureEvaluationRulesHydrated('').catch(() => {})"), 'apiAndCore.js must idle-hydrate eval rules for logged-in users');

  const auth = readText('src/features/authAndNavigation.js');
  assert.ok(auth.includes('prewarmAdminViewChunk();'), 'authAndNavigation.js must prewarm lazy admin chunk after login');

  const admin = readText('src/features/adminPanel.js');
  assert.ok(admin.includes("localStorage.getItem('rp_eval_rules_cache_v1') !== serializedEvalRules"), 'loadAdminData must keep both eval-rule cache keys synced without redundant writes');
  assert.ok(admin.includes("if (ruleKeysCount === 0 && typeof window.ensureEvaluationRulesHydrated === 'function')"), 'opening Evaluation Rules tab with empty state must hydrate rules automatically');

  const logoSize = fs.statSync(path.resolve(process.cwd(), 'public/logo.png')).size;
  const pwa512Size = fs.statSync(path.resolve(process.cwd(), 'public/pwa-512x512.png')).size;
  assert.ok(logoSize < 45000, `public/logo.png should stay optimized (<45KB), got ${logoSize}`);
  assert.ok(pwa512Size < 90000, `public/pwa-512x512.png should stay optimized (<90KB), got ${pwa512Size}`);
});

test('pre-launch deep bug pass: dual eval-rule cache sync prevents deleted-rule resurrection, logout resets typingtest filter & ambience writes are guarded', () => {
  const api = readText('src/features/apiAndCore.js');
  assert.ok(api.includes('function _syncEvalRulesCaches(rulesMap)'), 'apiAndCore.js must centralize dual eval-rule cache writes');
  assert.ok(
    api.includes("for (const k of ['steno_all_eval_rules', 'rp_eval_rules_cache_v1'])") &&
      api.includes('chosen = parsed;\n            break;'),
    '_hydrateEvalRulesFromLocalCachesIntoState must use fallback-only order instead of merging stale secondary cache'
  );
  assert.ok(
    api.includes("localStorage.removeItem('steno_all_eval_rules');\n          localStorage.removeItem('rp_eval_rules_cache_v1');"),
    'runOneTimeZeroSeedPurge must clear both eval-rule cache keys'
  );
  assert.ok(
    api.includes("portalState.currentSubtabFilter = { audio: 'ALL', pdf: 'ALL', pitman: 'ALL', typingtest: 'ALL', videocourse: 'ALL', cbttest: 'ALL' };"),
    'logout reset must clear typingtest subtab filter alongside all other tabs'
  );
  assert.ok(
    api.includes('_syncEvalRulesCaches({ ...dashRes.evaluationRulesMap });'),
    'dashboard sync must persist both eval-rule cache keys and window.allEvaluationRules'
  );

  const media = readText('src/features/mediaAndDictation.js');
  const delStart = media.indexOf('export async function deleteEvaluationRuleByKey(');
  const delBody = media.slice(delStart, delStart + 1200);
  assert.ok(
    delBody.includes("localStorage.setItem('steno_all_eval_rules', serialized);") &&
      delBody.includes("localStorage.setItem('rp_eval_rules_cache_v1', serialized);"),
    'deleteEvaluationRuleByKey must update both eval-rule cache keys'
  );

  const video = readText('src/features/videoAndTutor.js');
  const purgeStart = video.indexOf('export function purgeFakeInjectedRules()');
  const purgeBody = video.slice(purgeStart, purgeStart + 900);
  assert.ok(
    purgeBody.includes("localStorage.setItem('steno_all_eval_rules', serialized);") &&
      purgeBody.includes("localStorage.setItem('rp_eval_rules_cache_v1', serialized);"),
    'purgeFakeInjectedRules must update both eval-rule cache keys'
  );

  const cbt = readText('src/features/cbtArena.js');
  assert.ok(
    cbt.includes("for (const cacheKey of ['steno_all_eval_rules', 'rp_eval_rules_cache_v1'])") &&
      cbt.includes('break;'),
    'CBT cache hydration must stop at first populated cache to avoid resurrecting deleted rules'
  );
  assert.ok(
    cbt.includes('force\n              ? { ...fetched }'),
    'forced CBT rule refresh must replace local state with server map'
  );

  const admin = readText('src/features/adminPanel.js');
  assert.ok(
    admin.includes("if (typeof window.purgeFakeInjectedRules === 'function') window.purgeFakeInjectedRules();\n      window.allEvaluationRules = portalState.allEvaluationRules;"),
    'loadAdminData must keep window.allEvaluationRules synchronized'
  );

  const stateTs = readText('src/core/state.ts');
  assert.ok(
    stateTs.includes('!Array.isArray(parsed)') && stateTs.includes("'rp_eval_rules_cache_v1'"),
    'loadInitialEvaluationRules must reject arrays and fall back to rp_eval_rules_cache_v1'
  );

  const se2026 = readText('src/utils/studentEnhancements2026.js');
  assert.ok(
    se2026.includes('try { localStorage.setItem(TYPING_HALL_STORAGE_KEY, JSON.stringify(prefs)); } catch {}'),
    'Typing Hall ambience localStorage writes must be guarded against restricted/full storage'
  );
});
