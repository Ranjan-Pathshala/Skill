import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateOtpPriorityEmailReserve,
  evaluateSheetBloatWarning,
  validateUpiPaymentProofPrecheck,
  sanitizeLeadSubmission,
  validateParentProgressPin,
  computeRenewalCountdown,
  isAnnouncementTickerActiveNow,
  computeStreakWithGraceAndHolidays,
  resolveGuidedOnboardingSteps,
  slicePaginatedRows,
} from './institutePack2026.ts';

test('Gmail 100/day priority reserve keeps last 25 emails exclusively for OTP, password reset, and fee approval', () => {
  const bulkBlocked = evaluateOtpPriorityEmailReserve(25, 'periodic_report');
  assert.equal(bulkBlocked.allowed, false);
  assert.equal(bulkBlocked.bulkBudgetAvailable, 0);

  const otpAllowed = evaluateOtpPriorityEmailReserve(25, 'otp');
  assert.equal(otpAllowed.allowed, true);
  assert.equal(otpAllowed.isPriority, true);

  const bulkAllowed = evaluateOtpPriorityEmailReserve(40, 'scorecard');
  assert.equal(bulkAllowed.allowed, true);
  assert.equal(bulkAllowed.bulkBudgetAvailable, 15);
});

test('Sheet bloat detector warns cleanly at 10,000+ rows and marks 18,000+ critical', () => {
  assert.equal(evaluateSheetBloatWarning({ testHistoryRows: 1200, activityLogsRows: 900 }).level, 'ok');
  const warn = evaluateSheetBloatWarning({ testHistoryRows: 10500, activityLogsRows: 500 });
  assert.equal(warn.level, 'warning');
  assert.ok(warn.warnings.length >= 1);

  const crit = evaluateSheetBloatWarning({ testHistoryRows: 18500, activityLogsRows: 19000, driveProofCount: 1600 });
  assert.equal(crit.level, 'critical');
  assert.equal(crit.warnings.length, 3);
});

test('UPI payment pre-check enforces valid 12-digit UTR, blocks duplicates & tiny blank screenshots', () => {
  const blankImg = validateUpiPaymentProofPrecheck({
    utr: '432981726354',
    fileSizeBytes: 2048,
    mimeType: 'image/png',
  });
  assert.equal(blankImg.valid, false);
  assert.match(blankImg.error, /small\/blank/i);

  const dup = validateUpiPaymentProofPrecheck({
    utr: '432981726354',
    fileSizeBytes: 65000,
    mimeType: 'image/jpeg',
    knownExistingUtrs: ['432981726354'],
  });
  assert.equal(dup.valid, false);
  assert.match(dup.error, /already submitted/i);

  const placeholder = validateUpiPaymentProofPrecheck({ utr: '123456789012', fileSizeBytes: 50000, mimeType: 'image/jpeg' });
  assert.equal(placeholder.valid, false);

  const good = validateUpiPaymentProofPrecheck({ utr: '482910384756', fileSizeBytes: 85000, mimeType: 'image/png' });
  assert.equal(good.valid, true);
  assert.equal(good.normalizedUtr, '482910384756');
});

test('Lead CRM submission validates mobile/name and prevents Google Sheets formula injection', () => {
  const bad = sanitizeLeadSubmission({ name: 'A', mobile: '12345' });
  assert.equal(bad.valid, false);

  const ok = sanitizeLeadSubmission({
    name: 'Riya Sharma',
    mobile: '+91 9876543210',
    email: 'RIYA@Example.COM',
    targetGoal: '=SUM(A1:A2)',
    note: '+cmd|calc',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.mobile, '9876543210');
  assert.equal(ok.email, 'riya@example.com');
  assert.ok(ok.targetGoal.startsWith("'="));
  assert.ok(ok.note.startsWith("'+"));
});

test('Parent progress PIN rejects non-4-digit and trivial sequences', () => {
  assert.equal(validateParentProgressPin('1234').valid, false);
  assert.equal(validateParentProgressPin('0000').valid, false);
  assert.equal(validateParentProgressPin('12').valid, false);
  const ok = validateParentProgressPin('4829');
  assert.equal(ok.valid, true);
  assert.equal(ok.pin, '4829');
});

test('Renewal countdown classifies 7-day, 3-day, 1-day, and expired windows', () => {
  const now = Date.parse('2026-06-10T10:00:00Z');
  assert.equal(computeRenewalCountdown('2026-06-15', now).urgency, '7d');
  assert.equal(computeRenewalCountdown('2026-06-12', now).urgency, '3d');
  assert.equal(computeRenewalCountdown('2026-06-10', now).urgency, '1d');
  assert.equal(computeRenewalCountdown('2026-06-08', now).urgency, 'expired');
  assert.equal(computeRenewalCountdown('2026-07-15', now).urgency, 'ok');
});

test('Scheduled announcement ticker honors startAt/endAt windows without blocking', () => {
  const now = Date.parse('2026-06-10T12:00:00Z');
  assert.equal(
    isAnnouncementTickerActiveNow({
      active: true,
      message: 'Live Steno Test at 6 PM',
      startAt: '2026-06-10T10:00:00Z',
      endAt: '2026-06-10T18:00:00Z',
    }, now),
    true,
  );
  assert.equal(
    isAnnouncementTickerActiveNow({
      active: true,
      message: 'Future Test',
      startAt: '2026-06-11T10:00:00Z',
    }, now),
    false,
  );
});

test('Streak grace day + holiday pass preserves streak across holidays and 1 missed day per month', () => {
  const res = computeStreakWithGraceAndHolidays({
    todayIso: '2026-06-10',
    practiceDates: ['2026-06-10', '2026-06-09', '2026-06-06', '2026-06-05'],
    holidayDates: ['2026-06-08'], // June 8 holiday, June 7 bridged by 1 monthly grace day!
  });
  assert.equal(res.streakDays, 4);
  assert.equal(res.graceDaysUsedThisMonth, 1);
  assert.equal(res.graceBridgedDate, '2026-06-07');
  assert.deepEqual(res.holidayBridgedDates, ['2026-06-08']);
});

test('Guided onboarding and pagination helpers handle role checklists and page bounds', () => {
  const studentChecklist = resolveGuidedOnboardingSteps({
    isStaff: false,
    hasTargetGoal: true,
    testsAttemptedCount: 0,
    hasParentPin: false,
    hasWeakDrill: false,
    hasDutyCheckedIn: false,
    hasHandledQueueOrMonitor: false,
  });
  assert.equal(studentChecklist.roleLabel, 'Student');
  assert.equal(studentChecklist.completedCount, 1);

  const staffChecklist = resolveGuidedOnboardingSteps({
    isStaff: true,
    hasTargetGoal: true,
    testsAttemptedCount: 1,
    hasParentPin: false,
    hasWeakDrill: false,
    hasDutyCheckedIn: true,
    hasHandledQueueOrMonitor: true,
  });
  assert.equal(staffChecklist.roleLabel, 'Staff');
  assert.equal(staffChecklist.completedCount, 4);

  const page2 = slicePaginatedRows(Array.from({ length: 60 }, (_, i) => i + 1), 2, 25);
  assert.equal(page2.items.length, 25);
  assert.equal(page2.items[0], 26);
  assert.equal(page2.totalPages, 3);
});

test('Architectural constraint: zero referral code introduced in posterExport or institutePack2026', () => {
  const packCode = fs.readFileSync(path.join(process.cwd(), 'src/utils/institutePack2026.ts'), 'utf8');
  const posterCode = fs.readFileSync(path.join(process.cwd(), 'src/utils/posterExport.ts'), 'utf8');
  assert.ok(!/referral_code|invite_earn|referAndEarn/i.test(packCode + posterCode));
  assert.ok(!posterCode.includes('shareScorecardImage'));
});
