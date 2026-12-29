import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectSinglePriorityBanner,
  normalizeTrialLabel,
  getPlanComparisonRows,
  getKeyboardShortcutsList,
  getPermissionPresetConfig,
  pickRecommendedDrill,
  computeAdminInboxSummary,
} from './roleExperienceHelpers.ts';

test('selectSinglePriorityBanner picks strictly the highest-priority visible banner', () => {
  const empty = selectSinglePriorityBanner([]);
  assert.equal(empty.primaryId, null);
  assert.deepEqual(empty.secondaryIds, []);

  const stacked = selectSinglePriorityBanner([
    'dashboard-custom-promo-banner',
    'dashboard-free-tier-notice',
    'dashboard-plan-expiry-alert-banner',
    'dashboard-live-test-reminder-banner',
  ]);
  assert.equal(stacked.primaryId, 'dashboard-plan-expiry-alert-banner');
  assert.deepEqual(stacked.secondaryIds, [
    'dashboard-free-tier-notice',
    'dashboard-live-test-reminder-banner',
    'dashboard-custom-promo-banner',
  ]);

  const unverified = selectSinglePriorityBanner([
    'dashboard-free-tier-notice',
    'unverified-email-lock-banner',
  ]);
  assert.equal(unverified.primaryId, 'unverified-email-lock-banner');
  assert.deepEqual(unverified.secondaryIds, ['dashboard-free-tier-notice']);
});

test('normalizeTrialLabel converts legacy RP-Trail spellings consistently', () => {
  assert.equal(normalizeTrialLabel('RP-Trail'), 'RP-Trial');
  assert.equal(normalizeTrialLabel('rp-trail Free'), 'RP-Trial Free');
  assert.equal(normalizeTrialLabel(''), 'RP-Trial');
  assert.equal(normalizeTrialLabel('SSC Steno Batch'), 'SSC Steno Batch');
});

test('getPlanComparisonRows and getKeyboardShortcutsList provide complete structured entries', () => {
  const rows = getPlanComparisonRows();
  assert.ok(rows.length >= 8);
  assert.ok(rows.some((r) => /courier/i.test(r.feature)));
  assert.ok(rows.every((r) => r.trial && r.singleBatch && r.allAccess));

  const shortcuts = getKeyboardShortcutsList();
  assert.ok(shortcuts.some((s) => s.keys === '?'));
  assert.ok(shortcuts.some((s) => s.keys === 'G then D'));
});

test('getPermissionPresetConfig enforces least-privilege safe presets', () => {
  const uploader = getPermissionPresetConfig('content-uploader');
  assert.equal(uploader.dutyFlags.dutyUploadStaff, true);
  assert.equal(uploader.dutyFlags.requireDraftApproval, true);
  assert.equal(uploader.dutyFlags.allowStudentPii, false);
  assert.equal(uploader.dutyFlags.dutyFreeAccess, false);

  const support = getPermissionPresetConfig('fee-support-staff');
  assert.ok(support.adminSubtabs.includes('fees'));
  assert.ok(support.adminSubtabs.includes('books'));
  assert.equal(support.dutyFlags.dutyUploadStaff, false);

  const monitor = getPermissionPresetConfig('batch-monitor');
  assert.equal(monitor.dutyFlags.dutyMonitorCopy, true);
  assert.equal(monitor.dutyFlags.allowStudentPii, false);
});

test('pickRecommendedDrill recommends lowest-accuracy module and handles new learners', () => {
  const fresh = pickRecommendedDrill({ testsCompleted: 0 });
  assert.equal(fresh.tab, 'typingtest');

  const weakest = pickRecommendedDrill({
    testsCompleted: 12,
    lastAudioAccuracy: 71.4,
    lastTypingAccuracy: 94.2,
    lastCbtScorePct: 82.0,
  });
  assert.equal(weakest.tab, 'audio');
  assert.match(weakest.reason, /71%/);
});

test('computeAdminInboxSummary accurately separates paid vs trial and totals action items', () => {
  const summary = computeAdminInboxSummary({
    users: [
      { Role: 'superadmin', Batch: 'ALL' },
      { Role: 'user', Batch: 'RP-Trail' },
      { Role: 'user', Batch: 'SSC-Steno-2026' },
      { Role: 'member', Batch: 'RP-Trail' },
      { Role: 'admin', Batch: 'RP-Trail' },
    ],
    pendingFees: 3,
    pendingOrders: 2,
    openTickets: 4,
    pendingOutlines: 1,
    activeBatches: 5,
    liveTests: 2,
  });

  assert.equal(summary.totalUsers, 5);
  assert.equal(summary.paidCount, 2);
  assert.equal(summary.trialCount, 1);
  assert.equal(summary.totalActionItems, 10);
  assert.equal(summary.activeBatches, 5);
});
