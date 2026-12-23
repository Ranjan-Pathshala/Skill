import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DEFAULT_ONLINE_FAQS,
  computePlanExpiryReminders,
  computeStudentOnboardingChecklist,
  filterOnlineFaqs,
  normalizeLiveClassEntry
} from './onlineOpsHelpers.ts';

const readText = (p: string) => fs.readFileSync(p, 'utf8');

test('normalizeLiveClassEntry handles recordingUrl and rejects javascript: URLs', () => {
  const entry = normalizeLiveClassEntry({
    title: 'Hindi Shorthand Doubt Session',
    meetingUrl: 'https://zoom.us/j/123456',
    recordingUrl: 'https://youtu.be/abc123',
    status: 'Completed'
  });
  assert.ok(entry);
  assert.equal(entry.status, 'Completed');
  assert.equal(entry.recordingUrl, 'https://youtu.be/abc123');

  const replayOnly = normalizeLiveClassEntry({
    title: 'Replay Only Session',
    recordingUrl: 'https://youtu.be/xyz789'
  });
  assert.ok(replayOnly);
  assert.equal(replayOnly.meetingUrl, 'https://youtu.be/xyz789');

  const badUrl = normalizeLiveClassEntry({
    title: 'Unsafe',
    meetingUrl: 'javascript:alert(1)',
    recordingUrl: 'javascript:alert(2)'
  });
  assert.equal(badUrl, null);
});

test('filterOnlineFaqs filters by multi-token keyword search safely', () => {
  const all = filterOnlineFaqs(DEFAULT_ONLINE_FAQS, '');
  assert.ok(all.length >= 6);
  const hindi = filterOnlineFaqs(DEFAULT_ONLINE_FAQS, 'hindi mangal');
  assert.ok(hindi.length >= 1);
  assert.match(hindi[0].answer, /Mangal/i);
  const none = filterOnlineFaqs(DEFAULT_ONLINE_FAQS, 'zzz_no_match_999');
  assert.equal(none.length, 0);
});

test('computePlanExpiryReminders flags expired, 1d, 3d, and 7d windows and excludes staff', () => {
  const nowMs = new Date(2026, 5, 10, 10, 0, 0).getTime();
  const rows = [
    { UserID: 'U1', Name: 'Asha', Role: 'user', Batch: 'SSC-2026', enrollmentValidUntil: '2026-06-11' },
    { UserID: 'U2', Name: 'Ravi', Role: 'member', membershipPlan: 'Annual Pass', membershipValidUntil: '2026-06-13' },
    { UserID: 'U3', Name: 'Priya', Role: 'user', Batch: 'Court-2026', enrollmentValidUntil: '2026-06-17' },
    { UserID: 'U4', Name: 'Expired', Role: 'user', Batch: 'Old', enrollmentValidUntil: '2026-06-08' },
    { UserID: 'U5', Name: 'Long', Role: 'user', Batch: 'Next', enrollmentValidUntil: '2026-07-30' },
    { UserID: 'A1', Name: 'Admin', Role: 'admin', enrollmentValidUntil: '2026-06-10' }
  ];
  const res = computePlanExpiryReminders(rows, nowMs);
  assert.equal(res.length, 4);
  assert.deepEqual(res.map(r => [r.userId, r.urgency]), [
    ['U4', 'expired'],
    ['U1', '1d'],
    ['U2', '3d'],
    ['U3', '7d']
  ]);
});

test('computeStudentOnboardingChecklist tracks 3 steps and completion state', () => {
  const fresh = computeStudentOnboardingChecklist({ emailVerified: false, batch: 'RP-Trail' }, 0);
  assert.equal(fresh.totalCount, 3);
  assert.equal(fresh.completedCount, 0);
  assert.equal(fresh.allDone, false);

  const partial = computeStudentOnboardingChecklist({ emailVerified: true, batch: 'RP-Trail' }, 2);
  assert.equal(partial.completedCount, 2);
  assert.equal(partial.allDone, false);

  const complete = computeStudentOnboardingChecklist(
    { emailVerified: true, batch: 'SSC-2026', preferences: { parentName: 'Mr. Sharma', parentMobile: '9876543210' } },
    1
  );
  assert.equal(complete.completedCount, 3);
  assert.equal(complete.allDone, true);
});

test('Legacy franchise/offline references are cleaned up', () => {
  const adminJs = readText('src/features/adminPanel.js');
  const dashJs = readText('src/features/dashboardAndProfile.js');
  const feesJs = readText('src/features/feesAndBilling.js');
  const codeGs = readText('backend/Code.gs');

  assert.equal(adminJs.includes('window.loadAdminFranchiseBranches'), false);
  assert.equal(dashJs.includes("mode === 'branches'"), false);
  assert.equal(/only\\s\+offline\\s\+class/i.test(feesJs), false);
  assert.equal(codeGs.includes('Main Headquarter Branch'), false);
});

test('Turn 7 online-only upgrades are wired cleanly without excluded features', () => {
  const coreModals = readText('src/templates/modals/core-modals.html');
  const adminHtml = readText('src/templates/views/admin.html');
  const dashHtml = readText('src/templates/views/dashboard.html');
  const feedbackHtml = readText('src/templates/views/feedback.html');
  const feesJs = readText('src/features/feesAndBilling.js');
  const serverTs = readText('server.ts');
  const codeGs = readText('backend/Code.gs');
  const envEx = readText('.env.example');

  // Anti-piracy watermark overlays in video & image modals
  assert.ok(coreModals.includes('id="embedded-image-global-watermark"'));
  assert.ok(coreModals.includes('id="ref-video-global-watermark"'));
  assert.ok(coreModals.includes('id="universal-media-global-watermark"'));

  // Class replay library, Staff 2FA, Expiry Reminders inside unified #admin-sub-scheduled-alerts
  assert.ok(adminHtml.includes('id="adm-liveclass-recording-url"'));
  assert.ok(adminHtml.includes('id="admin-require-staff-2fa-chk"'));
  assert.ok(adminHtml.includes('id="admin-alerts-plan-expiry-card"'));
  assert.ok(dashHtml.includes('id="dash-lc-tab-replays"'));
  assert.ok(dashHtml.includes('id="dash-onboarding-checklist-card"'));

  // Fee dispute button & searchable Online FAQ
  assert.ok(feesJs.includes('openFeeDisputeTicket'));
  assert.ok(feedbackHtml.includes('id="help-online-faq-search"'));
  assert.ok(feedbackHtml.includes('id="help-online-faq-list"'));

  // Server-verified Razorpay auto-activation uses constant-time internal secret (never client flag)
  assert.ok(envEx.includes('RAZORPAY_INTERNAL_APPROVAL_SECRET='));
  assert.ok(serverTs.includes('delete feePayload.internalApprovalToken'));
  assert.ok(codeGs.includes('timingSafeEqualStr_'));
  assert.ok(codeGs.includes('RAZORPAY_INTERNAL_APPROVAL_SECRET'));

  // Excluded features #1 (DPDP data download/delete) and #2 (Public Certificate Verify) must NOT exist
  assert.equal(/downloadMyData|requestAccountDeletion|grievanceOfficer/i.test(adminHtml + dashHtml + feedbackHtml + codeGs), false);
  assert.equal(/publicCertificateVerify|verifyCertificatePublic/i.test(adminHtml + dashHtml + feedbackHtml + codeGs), false);
});
