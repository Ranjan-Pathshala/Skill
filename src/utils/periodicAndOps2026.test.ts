import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  PERIODIC_REPORT_ORDER,
  normalizePeriodicPeriod,
  getDuePeriodicPeriods,
  aggregateStudentPeriodicSummary,
  evaluatePeriodicEmailPlan,
  compareEmailQueuePriority,
  buildPeriodicStudentReportEmail,
} from './periodicReports';
import { checkSelfConflictAction } from './selfConflictGuard';
import {
  enqueueOfflineSubmission,
  readOfflineSubmissionQueue,
  removeOfflineSubmission,
  markOfflineSubmissionFailed,
} from './offlineDraftQueue';
import {
  classifyMistakePattern,
  summarizeMistakePatterns,
  evaluateKeyboardReadiness,
  SHORTHAND_QUICK_REMARKS,
} from './examOpsUpgrades';
import { buildCourierTrackingUrl, findDuplicatePaymentRefs } from './bookShipping';

const ROOT = process.cwd();

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  };
}

test('Periodic student progress emails support weekly, monthly, quarterly, half-yearly, and yearly windows', () => {
  assert.deepEqual(PERIODIC_REPORT_ORDER, ['weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly']);
  assert.equal(normalizePeriodicPeriod('half-yearly'), 'halfyearly');
  assert.equal(normalizePeriodicPeriod('Annual'), 'yearly');
  assert.equal(normalizePeriodicPeriod('invalid'), null);

  // Sunday Jan 1, 2023 UTC -> all 5 periods due!
  const jan1Sun = new Date('2023-01-01T08:00:00Z');
  assert.deepEqual(getDuePeriodicPeriods(jan1Sun), ['weekly', 'monthly', 'quarterly', 'halfyearly', 'yearly']);

  // Wednesday Apr 1, 2026 UTC -> monthly & quarterly due
  const apr1 = new Date('2026-04-01T08:00:00Z');
  assert.deepEqual(getDuePeriodicPeriods(apr1), ['monthly', 'quarterly']);

  const now = new Date('2026-12-26T10:00:00Z');
  const attempts = [
    { Category: 'Stenography Dictation', NetWPM: 92, Accuracy: 96, Timestamp: '2026-12-24T09:00:00Z' },
    { Category: 'Typing Test', NetWPM: 48, Accuracy: 98, Timestamp: '2026-12-20T09:00:00Z' },
    { Category: 'CBT Mock', NetWPM: 0, Accuracy: 82, Timestamp: '2026-11-15T09:00:00Z' },
    { Category: 'Typing Test', NetWPM: 40, Accuracy: 90, Timestamp: '2026-05-01T09:00:00Z' },
  ];

  const weekly = aggregateStudentPeriodicSummary(attempts, 'weekly', now);
  assert.equal(weekly.totalTests, 2);
  assert.equal(weekly.stenoTests, 1);
  assert.equal(weekly.typingTests, 1);
  assert.equal(weekly.avgWpm, 70);
  assert.equal(weekly.bestWpm, 92);

  const quarterly = aggregateStudentPeriodicSummary(attempts, 'quarterly', now);
  assert.equal(quarterly.totalTests, 3);
  assert.equal(quarterly.cbtTests, 1);

  const yearly = aggregateStudentPeriodicSummary(attempts, 'yearly', now);
  assert.equal(yearly.totalTests, 4);

  const mail = buildPeriodicStudentReportEmail('Rohan', weekly);
  assert.ok(mail.subject.includes('Weekly'));
  assert.ok(mail.htmlBody.includes('Rohan'));
  assert.ok(mail.htmlBody.includes('Spam/Promotions'));
});

test('Email queue reserves critical MailApp quota for OTP/payment/shipping first', () => {
  const plan = evaluatePeriodicEmailPlan(120, 80, 25);
  assert.equal(plan.canSendNow, 55);
  assert.equal(plan.queuedForLater, 65);
  assert.equal(plan.reservedForCritical, 25);

  const sorted = [
    { priority: 'periodic_report', createdAt: '2026-12-26T01:00:00Z' },
    { priority: 'shipping', createdAt: '2026-12-26T03:00:00Z' },
    { priority: 'otp', createdAt: '2026-12-26T04:00:00Z' },
    { priority: 'payment', createdAt: '2026-12-26T02:00:00Z' },
  ].sort(compareEmailQueuePriority);
  assert.deepEqual(
    sorted.map((x) => x.priority),
    ['otp', 'payment', 'shipping', 'periodic_report'],
  );
});

test('Self-conflict integrity guard blocks dual-role staff/monitors from approving their own records', () => {
  const blockedFee = checkSelfConflictAction({
    actorUserId: 'U101',
    actorEmail: 'monitor@example.com',
    targetUserId: 'U101',
    action: 'fee_verify',
  });
  assert.equal(blockedFee.allowed, false);
  assert.equal(blockedFee.isSelfAction, true);

  const blockedByEmail = checkSelfConflictAction({
    actorUserId: 'U999',
    actorEmail: 'Staff@Example.com',
    targetUserId: 'U102',
    targetEmail: 'staff@example.com',
    action: 'book_order_update',
  });
  assert.equal(blockedByEmail.allowed, false);

  const allowedOther = checkSelfConflictAction({
    actorUserId: 'U101',
    targetUserId: 'U202',
    action: 'shorthand_pad_review',
  });
  assert.equal(allowedOther.allowed, true);
});

test('Offline submission retry queue enqueues, marks failure, and removes items cleanly', () => {
  const storage = createMemoryStorage();
  enqueueOfflineSubmission(storage, {
    queueId: 'q1',
    action: 'saveTestResult',
    label: 'SSC Typing Test #4',
    payload: { wpm: 45 },
  });
  assert.equal(readOfflineSubmissionQueue(storage).length, 1);

  markOfflineSubmissionFailed(storage, 'q1', 'Timeout');
  const afterFail = readOfflineSubmissionQueue(storage);
  assert.equal(afterFail[0].attempts, 2);
  assert.equal(afterFail[0].lastError, 'Timeout');

  removeOfflineSubmission(storage, 'q1');
  assert.equal(readOfflineSubmissionQueue(storage).length, 0);
});

test('Mistake pattern analytics and keyboard readiness diagnostics classify exam errors accurately', () => {
  assert.equal(classifyMistakePattern({ expected: 'India', typed: 'india' }), 'capitalization');
  assert.equal(classifyMistakePattern({ expected: 'court,', typed: 'court' }), 'punctuation');
  assert.equal(classifyMistakePattern({ expected: 'parliament', typed: '' }), 'omission');
  assert.equal(classifyMistakePattern({ expected: '', typed: 'extra' }), 'extra_word');
  assert.equal(classifyMistakePattern({ expected: 'किताब', typed: 'कीताब' }), 'hindi_matra');

  const summary = summarizeMistakePatterns([
    { expected: 'India', typed: 'india' },
    { expected: 'Delhi', typed: 'delhi' },
    { expected: 'court,', typed: 'court' },
  ]);
  assert.equal(summary.totalMistakes, 3);
  assert.equal(summary.topPattern, 'capitalization');
  assert.ok(SHORTHAND_QUICK_REMARKS.length >= 3);

  const readiness = evaluateKeyboardReadiness({
    layout: 'remington_gail',
    capsLockOn: true,
    browserZoomPct: 125,
    hindiFontAvailable: false,
  });
  assert.equal(readiness.ok, false);
  assert.equal(readiness.warnings.length, 3);
});

test('Courier tracking URLs and duplicate payment reference detector work cleanly', () => {
  assert.ok(buildCourierTrackingUrl('Delhivery', '123456789').includes('delhivery.com/track/package/123456789'));
  assert.ok(buildCourierTrackingUrl('India Post', 'EK123456789IN').includes('indiapost.gov.in'));
  assert.ok(buildCourierTrackingUrl('DTDC', 'D998877').includes('dtdc.in'));

  const dups = findDuplicatePaymentRefs([
    { OrderID: 'ORD-1', PaymentRef: 'UTR12345', Status: 'PENDING' },
    { OrderID: 'ORD-2', PaymentRef: 'utr12345', Status: 'APPROVED' },
    { OrderID: 'ORD-3', PaymentRef: 'UTR99999', Status: 'PENDING' },
    { OrderID: 'ORD-4', PaymentRef: 'UTR99999', Status: 'CANCELLED' },
  ]);
  assert.deepEqual(dups, { UTR12345: ['ORD-1', 'ORD-2'] });
});

test('Architectural invariants: no referral system, no student/staff mode switcher, periodic email UI & Code.gs wired', () => {
  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  const codeGs = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  const apiCore = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  const adminSuite = fs.readFileSync(path.join(ROOT, 'src/utils/adminSuite2026.js'), 'utf8');

  // Stale Mobile Verification reminder removed
  assert.ok(!adminHtml.includes('Bulk Email &amp; Mobile Verification Reminders'));
  assert.ok(adminHtml.includes('Bulk Email Verification Reminders'));

  // No student/staff mode switcher & no referral system added
  assert.ok(!adminHtml.toLowerCase().includes('referral commission'));
  assert.ok(!codeGs.includes('REFERRAL_LEDGER'));

  // Real server-side media link check replaces no-cors probe
  assert.ok(!adminSuite.includes("mode: 'no-cors'"));
  assert.ok(adminSuite.includes("'checkMediaLinksHealth'"));

  // Periodic email UI + Queue + Sheet health + Handover wired
  assert.ok(adminHtml.includes('id="admin-alerts-periodic-reports-card"'));
  assert.ok(adminHtml.includes('id="as-sheet-health-card"'));
  assert.ok(adminHtml.includes('id="staff-shift-handover-card"'));
  assert.ok(codeGs.includes("'EMAIL_QUEUE'"));
  assert.ok(codeGs.includes('function handleQueuePeriodicStudentReports'));
  assert.ok(codeGs.includes('function handleGetSheetHealthStats'));
  assert.ok(codeGs.includes('function handleCheckMediaLinksHealth'));
  assert.ok(codeGs.includes('function handleSaveShiftHandoverNote'));

  // Matching schema version
  const gasVer = (codeGs.match(/var BACKEND_SCHEMA_VERSION = '([^']+)'/) || [])[1];
  const feVer = (apiCore.match(/export const EXPECTED_BACKEND_SCHEMA_VERSION = '([^']+)'/) || [])[1];
  assert.equal(gasVer, feVer);
});
