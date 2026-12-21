import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  clearAllMemoizedJsonStorage,
  isLiveTestCardPassageLoading,
  readMemoizedJsonStorage,
} from './loadingStability.ts';
import {
  clearAllMaterialBytesCache,
  getCachedMaterialBytes,
  putCachedMaterialBytes,
} from './materialCache.ts';

const ROOT = path.resolve(process.cwd());
const readText = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('backend/Code.gs parses cleanly as ES5 JavaScript', () => {
  const code = readText('backend/Code.gs');
  assert.doesNotThrow(() => new vm.Script(code, { filename: 'backend/Code.gs' }));
});

test('isLiveTestCardPassageLoading gates only when material is unready or counts empty while portal is syncing', () => {
  assert.equal(isLiveTestCardPassageLoading({ isPortalDataLoading: false, isMaterialReady: false, wordCount: 0 }), true);
  assert.equal(isLiveTestCardPassageLoading({ isPortalDataLoading: false, isMaterialReady: true, wordCount: 0 }), false);
  assert.equal(isLiveTestCardPassageLoading({ isPortalDataLoading: true, isMaterialReady: true, wordCount: 250 }), false);
  assert.equal(isLiveTestCardPassageLoading({ isPortalDataLoading: true, isMaterialReady: true, wordCount: 0, strokeCount: 0 }), true);
});

test('clearAllMemoizedJsonStorage and clearAllMaterialBytesCache clear in-memory caches cleanly', async () => {
  const origWindow = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>();
  store.set('test_rules_key', JSON.stringify({ ruleA: 123 }));
  (globalThis as Record<string, unknown>).window = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    const val = readMemoizedJsonStorage('test_rules_key', {});
    assert.deepEqual(val, { ruleA: 123 });
    clearAllMemoizedJsonStorage();
    store.set('test_rules_key', JSON.stringify({ ruleA: 456 }));
    const freshVal = readMemoizedJsonStorage('test_rules_key', {});
    assert.deepEqual(freshVal, { ruleA: 456 });
  } finally {
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = origWindow;
    }
  }

  const bytes = new Uint8Array(64).fill(7);
  await putCachedMaterialBytes('https://example.com/audio1.mp3', bytes, 'audio/mpeg', 'MAT_1');
  const hit = await getCachedMaterialBytes('https://example.com/audio1.mp3', 'MAT_1');
  assert.ok(hit && hit.byteLength === 64);

  await clearAllMaterialBytesCache();
  const miss = await getCachedMaterialBytes('https://example.com/audio1.mp3', 'MAT_1');
  assert.equal(miss, null);
});

test('Backend & Frontend fixes for eval rules caching, liveTestId unredaction, logout & audio transitions are wired', () => {
  const codeGs = readText('backend/Code.gs');
  assert.match(codeGs, /RP_EVAL_RULES_MAP_V1_/);
  assert.match(codeGs, /invalidateSheetCache\([\s\S]*EVALUATION_RULES[\s\S]*RP_EVAL_RULES_MAP_V1_/);
  assert.match(codeGs, /handleGetMaterials[\s\S]*liveTestId/);
  assert.match(codeGs, /handleGetStreamRecord[\s\S]*replace\(\/__STAGE_\\d\+\$\/i,\s*''\)/);
  assert.match(codeGs, /all_india/);

  const apiJs = readText('src/features/apiAndCore.js');
  assert.match(apiJs, /isMaterialPayloadHydrated\(item,\s*typeHint\s*=\s*'',\s*opts\s*=\s*(?:null|\{\})\)/);
  assert.match(apiJs, /ignoreLocked/);
  assert.match(apiJs, /clearAllMemoizedJsonStorage/);
  assert.match(apiJs, /clearAllMaterialBytesCache/);
  assert.match(apiJs, /ensureEvaluationRulesHydrated[\s\S]*apiCall\('getEvaluationRules'/);
  assert.match(apiJs, /probeBlobDurationAndWarm/);

  const cbtJs = readText('src/features/cbtArena.js');
  assert.match(cbtJs, /res\.rulesMap[\s\S]*res\.evaluationRulesMap/);

  const liveHtml = readText('src/templates/views/livetests.html');
  assert.match(liveHtml, /refreshLiveTestsFromServer\(this\)/);

  const mediaJs = readText('src/features/mediaAndDictation.js');
  assert.match(mediaJs, /ev\.source\s*!==\s*activeYtIframe\.contentWindow/);
  assert.match(mediaJs, /playerState\s*===\s*0[\s\S]*switchDictationMergedTrack\(curIdx\s*\+\s*1/);
  assert.match(mediaJs, /isMaterialPayloadHydrated\(foundAudio,\s*'audio',\s*\{\s*ignoreLocked:\s*true\s*\}\)/);
  assert.match(mediaJs, /_isLiveTestMaterialHydratedForCard[\s\S]*ignoreLocked:\s*true/);
  assert.match(mediaJs, /export\s+async\s+function\s+refreshLiveTestsFromServer/);
  assert.match(mediaJs, /__rpGaplessAdvancingFrom/);
  assert.match(mediaJs, /delete el\.dataset\.rpReadyGateBound/);
  assert.match(mediaJs, /scopeFilter === 'ALL_INDIA' && !isAllIndia/);

  assert.match(apiJs, /export function _mergeSingleMaterialPreservingHydrated/);
  assert.match(apiJs, /prevWasUnlocked && hasRichPayload/);

  const weakJs = readText('src/features/weakVaultAndPlanner.js');
  assert.match(weakJs, /const isStaffViewer\s*=/);

  assert.match(apiJs, /if \(item\.Locked === true\) return !ignoreLocked;/);
  assert.match(apiJs, /if \(ignoreEpoch \|\| liveTestIdClean\) streamPayload\._keepAliveOnNav = true;/);
  assert.match(apiJs, /if \(ignoreEpoch \|\| liveTestIdClean\) matReqPayload\._keepAliveOnNav = true;/);
  assert.match(mediaJs, /_isValidPassagePayload/);
  assert.match(mediaJs, /STREAM_REF:\|CBT_SHEET:/);
  assert.match(mediaJs, /didHydrate \? 15000 : (1000|12000)/);
  assert.match(mediaJs, /parseFloat\(String\(wpmLabel\)\)/);
  assert.match(mediaJs, /if \(isAdmin && !window\._rpGasProxyUnavailable[\s\S]*?fetch\('\/api\/live-test-reminders'/);
  assert.match(apiJs, /function _detachMediaUsingBlobUrl\(targetUrl\)/);
  assert.match(apiJs, /setTimeout\(revokeAll,\s*150\)/);
});

