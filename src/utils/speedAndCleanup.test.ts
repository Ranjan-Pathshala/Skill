import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const rootDir = path.resolve(import.meta.dirname, '..', '..');
const readText = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8');

test('Backend removes dead duplicate chunked ScriptCache helpers and optimizes admin/upload hot paths', () => {
  const codeGs = readText('backend/Code.gs');
  assert.doesNotThrow(() => new Function(codeGs), 'backend/Code.gs must parse cleanly');

  // Dead duplicate helpers removed (canonical helpers are cachePutChunked/cacheGetChunked)
  assert.ok(!codeGs.includes('function putChunkedScriptCache_('), 'Dead putChunkedScriptCache_ must be removed');
  assert.ok(!codeGs.includes('function getChunkedScriptCache_('), 'Dead getChunkedScriptCache_ must be removed');
  assert.ok(!codeGs.includes('function removeChunkedScriptCache_('), 'Dead removeChunkedScriptCache_ must be removed');
  assert.ok(codeGs.includes('function cachePutChunked(') && codeGs.includes('function cacheGetChunked('));

  // Restricted admin path preloads USERS before reading
  assert.ok(
    codeGs.includes("if (callerAdminRole === 'admin' && callerAdminIdLow) {\n    preloadCachedSheetsBatch_(['USERS']);"),
    'handleGetAdminData must preload USERS before checking restricted admin scope',
  );

  // Empty-title uploads skip 40-row dedup sheet scan
  assert.ok(
    codeGs.includes('var existingRows = normTitleIn ? (getSheetData(sheetName) || []) : [];'),
    'handleUploadMaterial must skip dedup scan when title is empty',
  );
});

test('Server SWR cache TTLs, Admin Panel render guards, and CSS paint containment stay active', () => {
  const serverTs = readText('server.ts');
  const adminJs = readText('src/features/adminPanel.js');
  const polishCss = readText('src/styles/theme-polish.css');

  // Tuned server SWR cache TTLs & static precompressed cache cap
  assert.ok(serverTs.includes('getPublicStats: { ttlMs: 30000, swrMs: 600000 }'));
  assert.ok(serverTs.includes('getDashboardData: { ttlMs: 90000, swrMs: 1800000 }'));
  assert.ok(serverTs.includes('getAdminData: { ttlMs: 120000, swrMs: 1800000 }'));
  assert.ok(serverTs.includes('getMaterials: { ttlMs: 180000, swrMs: 1800000 }'));
  assert.ok(serverTs.includes('STATIC_COMPRESSED_CACHE.size < 240'));

  // Admin Panel skips redundant batch dropdown rebuilds, user re-normalization & policy hydration per keystroke
  assert.ok(adminJs.includes('window._rpLastAdminBatchSig !== curBatchSig'));
  assert.ok(adminJs.includes('if (u && u._rpNorm === true) return u;'));
  assert.ok(adminJs.includes('if (!window._rpAutoDeleteUiHydratedOnce)'));

  // CSS rendering containment for off-screen rows and inactive heavy views
  assert.ok(polishCss.includes('content-visibility: auto;'));
  assert.ok(polishCss.includes('contain: layout style;'));
});
