import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeTypingHighlightSegments,
  shouldRecordProctoringViolation,
  diffHeaderViewportMetrics,
  computeTotalActiveStudySeconds,
  normalizeProxyCachePayload,
} from './performanceHelpers.ts';

const ROOT = process.cwd();

test('computeTypingHighlightSegments splits reference text into at most 3 segments accurately', () => {
  assert.deepEqual(computeTypingHighlightSegments('', 0), {
    beforeText: '',
    activeChar: '',
    activeIsCompleted: false,
    afterText: '',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello World', 0), {
    beforeText: '',
    activeChar: 'H',
    activeIsCompleted: false,
    afterText: 'ello World',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello World', 5), {
    beforeText: 'Hello',
    activeChar: ' ',
    activeIsCompleted: false,
    afterText: 'World',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello', 5), {
    beforeText: 'Hell',
    activeChar: 'o',
    activeIsCompleted: true,
    afterText: '',
  });

  assert.deepEqual(computeTypingHighlightSegments('Hello', 99), {
    beforeText: 'Hell',
    activeChar: 'o',
    activeIsCompleted: true,
    afterText: '',
  });
});

test('shouldRecordProctoringViolation deduplicates simultaneous blur + visibilitychange focus events', () => {
  assert.equal(shouldRecordProctoringViolation('focus', 10000, 0, 1500), true);
  // Simultaneous visibilitychange 12ms after blur must be suppressed
  assert.equal(shouldRecordProctoringViolation('focus', 10012, 10000, 1500), false);
  // After cooldown expires, a genuinely new tab switch is counted
  assert.equal(shouldRecordProctoringViolation('focus', 12000, 10000, 1500), true);
  // Non-focus violations (fullscreen exit) are not suppressed by focus timestamp
  assert.equal(shouldRecordProctoringViolation('fullscreen', 10050, 10000, 1500), true);
});

test('diffHeaderViewportMetrics avoids redundant root CSS var writes when metrics are unchanged', () => {
  const first = { vvh: 900, vvTop: 0, headerBottom: 68, isShortVkb: false, isScrolled: false };
  const initialDiff = diffHeaderViewportMetrics(null, first);
  assert.equal(initialDiff.anyChanged, true);
  assert.equal(initialDiff.changedVvh, true);
  assert.equal(initialDiff.changedHeaderBottom, true);

  // Identical frame on scroll within same threshold -> zero DOM mutations
  const sameDiff = diffHeaderViewportMetrics(first, { ...first });
  assert.equal(sameDiff.anyChanged, false);
  assert.equal(sameDiff.changedVvh, false);
  assert.equal(sameDiff.changedHeaderBottom, false);
  assert.equal(sameDiff.changedScrolled, false);

  // Only scroll state toggled -> only header class should update
  const scrollDiff = diffHeaderViewportMetrics(first, { ...first, isScrolled: true });
  assert.equal(scrollDiff.anyChanged, true);
  assert.equal(scrollDiff.changedScrolled, true);
  assert.equal(scrollDiff.changedVvh, false);
  assert.equal(scrollDiff.changedHeaderBottom, false);
});

test('computeTotalActiveStudySeconds does not double-count persisted seconds', () => {
  assert.equal(computeTotalActiveStudySeconds(120, 0), 120);
  assert.equal(computeTotalActiveStudySeconds(120, 7), 127);
  assert.equal(computeTotalActiveStudySeconds(-5, -10), 0);
});

test('normalizeProxyCachePayload strips transport metadata so /api/gas-warm matches real browser requests', () => {
  const browserPublicPayload = {
    deviceName: 'Chrome on Windows',
    authDeviceName: 'Chrome on Windows',
    deviceId: 'DEV-123',
    authDeviceId: 'DEV-123',
    sessionToken: 'SESS-abc',
    authSessionToken: 'SESS-abc',
    authUserId: 'U-1',
    requesterId: 'U-1',
    requesterName: 'Alice',
  };
  const warmPayload = {};
  assert.deepEqual(
    normalizeProxyCachePayload(browserPublicPayload, true),
    normalizeProxyCachePayload(warmPayload, true),
  );

  // For user-scoped actions, preserve semantic parameters while stripping device/session transport keys
  const userPayload = {
    userId: 'U-1',
    type: 'audio',
    deviceName: 'Safari on iOS',
    deviceId: 'DEV-999',
    sessionToken: 'SESS-xyz',
  };
  assert.deepEqual(normalizeProxyCachePayload(userPayload, false), {
    type: 'audio',
    userId: 'U-1',
  });
});

test('startup & backend performance invariants hold across index.html and backend/Code.gs', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(!html.includes('pdf-lib.min.js'), 'index.html must lazy-load pdf-lib instead of blocking startup');
  assert.ok(!html.includes('pdf.min.js'), 'index.html must lazy-load pdf.js instead of blocking startup');
  assert.ok(!html.includes('d3.v7.min.js'), 'index.html must lazy-load d3 instead of blocking startup');
  assert.ok(!html.includes('npm/chart.js'), 'index.html must lazy-load Chart.js instead of blocking startup');

  const gasCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(gasCode.includes('function getLastSheetRowsFast_('), 'backend/Code.gs must define getLastSheetRowsFast_');
  assert.ok(
    gasCode.includes("getLastSheetRowsFast_('ACTIVITY_LOGS', 120)"),
    'handleGetPublicStats must use tail-only ACTIVITY_LOGS read',
  );

  const apiCode = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(
    apiCode.includes("'getMandatoryMobileVerificationSetting': true"),
    'getMandatoryMobileVerificationSetting must be in READ_ONLY_ACTIONS so it never wipes _shortReadCache',
  );
  assert.ok(
    apiCode.includes('_publicFooterStatsInFlight'),
    'fetchPublicFooterStats must deduplicate concurrent boot requests',
  );
});

