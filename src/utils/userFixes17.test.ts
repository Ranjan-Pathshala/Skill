import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatVerbFormsV1ToV5Label,
  getVerbFormsV1ToV5,
  getVerbRoot,
  isVerbFormPair,
} from './evaluationEngine.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Verb Forms V1-V5 covers invariant, irregular, and regular verbs accurately', () => {
  assert.deepEqual(getVerbFormsV1ToV5('cut'), { v1: 'cut', v2: 'cut', v3: 'cut', v4: 'cutting', v5: 'cuts' });
  assert.deepEqual(getVerbFormsV1ToV5('go'), { v1: 'go', v2: 'went', v3: 'gone', v4: 'going', v5: 'goes' });
  assert.deepEqual(getVerbFormsV1ToV5('went'), { v1: 'go', v2: 'went', v3: 'gone', v4: 'going', v5: 'goes' });
  assert.deepEqual(getVerbFormsV1ToV5('write'), { v1: 'write', v2: 'wrote', v3: 'written', v4: 'writing', v5: 'writes' });
  assert.deepEqual(getVerbFormsV1ToV5('walk'), { v1: 'walk', v2: 'walked', v3: 'walked', v4: 'walking', v5: 'walks' });
  assert.equal(getVerbRoot('cutting'), 'cut');
  assert.equal(getVerbRoot('went'), 'go');
  assert.equal(getVerbRoot('written'), 'write');
  assert.equal(isVerbFormPair('go', 'goes'), true);
  assert.equal(isVerbFormPair('cut', 'cutting'), true);
  assert.equal(isVerbFormPair('go', 'went'), true);
  assert.equal(isVerbFormPair('apple', 'apples'), false);
  const cutLabel = formatVerbFormsV1ToV5Label('cut');
  assert.ok(cutLabel.includes('cut') && cutLabel.includes('cutting') && cutLabel.includes('cuts'));
});

test('Typing evaluation reuses V1-V5 verb helpers and merges Extra/Wrong scorecard cards', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  assert.ok(typingJs.includes('isVerbFormPair'), 'typingAndEvaluation.js must use isVerbFormPair before singular/plural');
  assert.ok(typingJs.includes('formatVerbFormsV1ToV5Label'), 'Section B must render V1-V5 reference forms');
  assert.ok(typingJs.includes('Extra / Wrong (Extra Rule)'), 'Scorecard must merge Extra and Wrong words into one card');
  assert.ok(typingJs.includes('Wrong (Extra Rule)'), 'Merged card must preserve "Wrong (Extra Rule)" wording');
  assert.ok(typingJs.includes('stampTopWatermarkOnPdfBytes'), 'Downloaded PDFs must keep top-of-page watermark stamping');
});

test('CBT Start Test uses cache-first rules hydration and remote question caching', () => {
  const cbtJs = read('src/features/cbtArena.js');
  assert.ok(cbtJs.includes('_hydrateCbtRulesFromLocalCache'), 'CBT arena must hydrate localStorage rules cache even on cold start');
  assert.ok(cbtJs.includes('_readCachedRemoteCbtQuestions'), 'CBT arena must cache remote JSON questions');
  assert.ok(!cbtJs.includes('}, 260);'), 'CBT resume flow must not add an unnecessary 260ms delay');
});

test('PDF viewer removes duplicate overlays, removes video watermark, and hardens 400 MB streaming', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  const modalsHtml = read('src/templates/modals/core-modals.html');
  assert.ok(!modalsHtml.includes('rp-video-watermark-layer'), 'Video modal must not duplicate the site-wide watermark');
  assert.ok(!mediaJs.includes('rp-pdf-page-watermark'), 'PDF viewer must not inject extra per-page DOM watermark overlays');
  assert.ok(!mediaJs.includes('ctx.rotate(angleRad)'), 'PDF canvas must not paint a duplicate diagonal watermark');
  assert.ok(mediaJs.includes('Date.now() + 420000'), 'Large PDF disk cache poll deadline should allow 7 minutes for 400 MB files');
  assert.ok(mediaJs.includes('prepResp.status === 202'), 'Idle disk cache poll must handle HTTP 202');
  assert.ok(mediaJs.includes('attempt < 4'), 'Range chunk retries must allow up to 4 attempts');
});

test('Admin Sub Tabs, Banner (all 3 cards), and Evaluation tables unfreeze first columns', () => {
  const css = read('src/styles/theme-polish.css');
  for (const sel of [
    '#admin-subtabs-table-container',
    '#admin-date-banners-table-container',
    '#admin-banners-table-container',
    '#admin-dashboard-banners-table-container',
    '#admin-maintenance-status-container',
    '#admin-eval-rules-table-container',
  ]) {
    assert.ok(css.includes(`${sel} > table th:first-child`), `Expected unfreeze rule for ${sel}`);
  }
});

test('Admin Live Tests includes multi-select checkboxes and bulk delete/notify actions', () => {
  const adminHtml = read('src/templates/views/admin.html');
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(adminHtml.includes('id="admin-live-tests-bulk-bar"'), 'Admin Live Tests must include bulk action toolbar');
  assert.ok(adminHtml.includes('bulkDeleteSelectedLiveTests'), 'Bulk toolbar must include Delete Selected action');
  assert.ok(adminHtml.includes('id="admin-live-test-bulk-notify-channel"'), 'Bulk toolbar must include notification channel selector');
  assert.ok(adminHtml.includes('<option value="email">'), 'Channel selector must include Email option');
  assert.ok(adminHtml.includes('bulkNotifySelectedLiveTests'), 'Bulk toolbar must include Send Alert notification action');
  assert.ok(mediaJs.includes('id="admin-live-tests-select-all"'), 'Live Tests table must include Select All checkbox');
  assert.ok(mediaJs.includes('rp-live-test-row-chk'), 'Live Tests rows must include selection checkboxes');
});
