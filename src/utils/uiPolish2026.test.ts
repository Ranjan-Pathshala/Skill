import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CANONICAL_FEATURE_NAMES,
  STUDENT_MOBILE_BOTTOM_NAV,
  ONBOARDING_TOUR_STEPS,
  getCanonicalFeatureLabel,
  resolveActiveMobileNavId,
  computeAdminActionQueue,
  buildSkeletonMarkup,
} from './uiPolish2026.ts';

test('canonical feature naming glossary preserves standardized portal labels', () => {
  assert.equal(getCanonicalFeatureLabel('batchhub', 'full'), 'Batch Monitor & Communication');
  assert.equal(getCanonicalFeatureLabel('feedback', 'full'), 'Help Desk & Contacts');
  assert.equal(getCanonicalFeatureLabel('batch-leaderboard', 'full'), 'Batch Leaderboard');
  assert.equal(getCanonicalFeatureLabel('scheduled-alerts', 'full'), 'Alerts & Telegram');
  assert.equal(getCanonicalFeatureLabel('test', 'full'), 'Results & History');
  assert.equal(getCanonicalFeatureLabel('audio', 'short'), 'Steno');
  assert.equal(getCanonicalFeatureLabel('unknown-tab', 'full'), 'unknown-tab');
  assert.ok(Object.keys(CANONICAL_FEATURE_NAMES).length >= 18);
});

test('mobile bottom nav defines 4 thumb-friendly student destinations and resolves active tab', () => {
  assert.equal(STUDENT_MOBILE_BOTTOM_NAV.length, 4);
  assert.equal(resolveActiveMobileNavId('dashboard'), 'home');
  assert.equal(resolveActiveMobileNavId('livetests'), 'live');
  assert.equal(resolveActiveMobileNavId('typingtest'), 'practice');
  assert.equal(resolveActiveMobileNavId('audio'), 'practice');
  assert.equal(resolveActiveMobileNavId('cbttest'), 'practice');
  assert.equal(resolveActiveMobileNavId('test'), 'results');
  assert.equal(resolveActiveMobileNavId('batch-leaderboard'), 'results');
  assert.equal(resolveActiveMobileNavId('profile'), 'menu');
});

test('onboarding tour has exactly 3 clear steps targeting live portal tabs', () => {
  assert.equal(ONBOARDING_TOUR_STEPS.length, 3);
  assert.deepEqual(
    ONBOARDING_TOUR_STEPS.map((s) => s.targetTab),
    ['audio', 'test', 'livetests']
  );
  assert.ok(ONBOARDING_TOUR_STEPS.every((s) => s.title.length > 0 && s.ctaLabel.length > 0));
});

test('computeAdminActionQueue counts pending items accurately and ignores replied/resolved entries', () => {
  const summary = computeAdminActionQueue(
    {
      feeLedger: [
        { ReceiptNo: 'R1', status: 'Pending Verification' },
        { ReceiptNo: 'R2', status: 'Approved' },
        { ReceiptNo: 'R1', status: 'Pending Verification' }, // duplicate
      ],
      feedback: [
        { ID: 'T1', status: 'Open', reply: '' },
        { ID: 'T2', status: 'Open', reply: 'Checked and fixed!' }, // replied -> handled
        { ID: 'T3', status: 'Resolved', reply: '' },
      ],
      outlineRequests: [
        { ID: 'O1', status: 'Pending', outlineUrl: '' },
        { ID: 'O2', status: 'Pending', outlineUrl: 'https://example.com/o2.png' }, // answered
      ],
      scheduledLiveTests: [
        { ID: 'L1', status: 'Scheduled' },
        { ID: 'L2', status: 'Completed' },
      ],
    },
    [{ ID: 'L3', status: 'Live' }]
  );
  assert.equal(summary.pendingFees, 1);
  assert.equal(summary.openTickets, 1);
  assert.equal(summary.pendingOutlines, 1);
  assert.equal(summary.scheduledLiveTests, 2);
  assert.equal(summary.totalPending, 3);
});

test('buildSkeletonMarkup clamps row count and emits accessible shimmer placeholders', () => {
  const html = buildSkeletonMarkup(3);
  assert.equal((html.match(/rp-skeleton-card/g) || []).length, 3);
  assert.ok(html.includes('role="status"'));
  assert.equal((buildSkeletonMarkup(99).match(/rp-skeleton-card/g) || []).length, 8);
  assert.equal((buildSkeletonMarkup(0).match(/rp-skeleton-card/g) || []).length, 3);
});
