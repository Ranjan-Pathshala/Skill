import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CANNED_SUPPORT_REPLIES,
  buildPolicyConsentRecord,
  computeSupportTicketSla,
  detectSuspiciousAccountSharing,
  filterLiveClassesForUser,
  formatSupportTicketId,
  normalizeLiveClassEntry,
  normalizeTicketStatus,
  sanitizeLiveClassUrl,
  summarizeStaffAccountability,
} from './onlineOpsHelpers.ts';

const ROOT = path.resolve('.');

function readText(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('Support ticket IDs, statuses, canned replies, and 12h/24h SLA computation work accurately', () => {
  assert.equal(formatSupportTicketId('FBD-123456'), 'RP-TKT-123456');
  assert.equal(formatSupportTicketId('rp-tkt-999'), 'RP-TKT-999');
  assert.equal(normalizeTicketStatus('Pending Review', false), 'In Progress');
  assert.equal(normalizeTicketStatus('', true), 'Resolved');
  assert.equal(normalizeTicketStatus('', false), 'Open');

  const baseNow = Date.parse('2026-12-23T12:00:00.000Z');
  const openUrgentOverdue = computeSupportTicketSla({
    id: 'FBD-101',
    submittedDate: '2026-12-22T20:00:00.000Z',
    status: 'Open',
    priority: 'High / Urgent',
    nowMs: baseNow,
  });
  assert.equal(openUrgentOverdue.ticketId, 'RP-TKT-101');
  assert.equal(openUrgentOverdue.isOverdue, true);
  assert.match(openUrgentOverdue.slaLabel, /Overdue.*12h SLA/);

  const normalWithinSla = computeSupportTicketSla({
    id: 'RP-TKT-202',
    submittedDate: '2026-12-23T06:00:00.000Z',
    status: 'In Progress',
    priority: 'Normal',
    nowMs: baseNow,
  });
  assert.equal(normalWithinSla.isOverdue, false);
  assert.equal(normalWithinSla.status, 'In Progress');
  assert.match(normalWithinSla.slaLabel, /SLA 24h/);

  const resolvedInfo = computeSupportTicketSla({
    id: 'RP-TKT-303',
    submittedDate: '2026-12-20T00:00:00.000Z',
    adminResponse: 'Fixed and verified',
    nowMs: baseNow,
  });
  assert.equal(resolvedInfo.status, 'Resolved');
  assert.equal(resolvedInfo.isOverdue, false);
  assert.ok(CANNED_SUPPORT_REPLIES.length >= 4);
});

test('Live class URL sanitization blocks unsafe schemes and batch filtering scopes student classes', () => {
  assert.equal(sanitizeLiveClassUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeLiveClassUrl('data:text/html,<script>1</script>'), '');
  assert.equal(sanitizeLiveClassUrl('https://meet.google.com/abc-defg-hij'), 'https://meet.google.com/abc-defg-hij');

  const safeClass = normalizeLiveClassEntry({
    classId: 'LC-1',
    title: 'Morning Shorthand Speed Drill',
    batchName: 'SSC Steno 2026',
    platform: 'Zoom',
    meetingUrl: 'https://zoom.us/j/123456',
    status: 'Live Now',
  });
  const unsafeClass = normalizeLiveClassEntry({
    classId: 'LC-BAD',
    title: 'Bad Class',
    meetingUrl: 'javascript:alert(1)',
  });
  assert.ok(safeClass);
  assert.equal(safeClass.status, 'Live Now');
  assert.equal(unsafeClass, null);

  const otherBatchClass = normalizeLiveClassEntry({
    classId: 'LC-2',
    title: 'Court Exam Batch Doubt Class',
    batchName: 'High Court Batch',
    meetingUrl: 'https://meet.google.com/xyz-abcd-efg',
  })!;
  const publicClass = normalizeLiveClassEntry({
    classId: 'LC-3',
    title: 'Open Orientation Webinar',
    batchName: 'ALL',
    meetingUrl: 'https://youtube.com/live/open',
  })!;

  const studentVisible = filterLiveClassesForUser([safeClass, otherBatchClass, publicClass], 'user', ['SSC Steno 2026']);
  assert.deepEqual(studentVisible.map((c) => c.classId), ['LC-1', 'LC-3']);

  const memberVisible = filterLiveClassesForUser([safeClass, otherBatchClass, publicClass], 'member', []);
  assert.equal(memberVisible.length, 3);
});

test('Suspicious account sharing detection flags distinct IPs, session displacements, and rapid logins', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  const alerts = detectSuspiciousAccountSharing(
    [
      { UserID: 'RP101', ActivityType: 'USER_LOGIN', IPAddress: '103.1.1.1', Timestamp: '2026-12-23T10:00:00.000Z' },
      { UserID: 'RP101', ActivityType: 'USER_LOGIN', IPAddress: '103.1.1.2', Timestamp: '2026-12-23T10:15:00.000Z' },
      { UserID: 'RP101', ActivityType: 'SESSION_CONFLICT', Details: 'Displaced another device', IPAddress: '103.1.1.3', Timestamp: '2026-12-23T10:30:00.000Z' },
      { UserID: 'RP101', ActivityType: 'SESSION_CONFLICT', Details: 'Displaced on new IP', IPAddress: '103.1.1.4', Timestamp: '2026-12-23T10:45:00.000Z' },
      { UserID: 'RP102', ActivityType: 'USER_LOGIN', IPAddress: '49.1.1.1', Timestamp: '2026-12-23T11:00:00.000Z' },
      // Old log outside 24h window should be ignored
      { UserID: 'RP102', ActivityType: 'USER_LOGIN', IPAddress: '49.1.1.2', Timestamp: '2026-12-20T11:00:00.000Z' },
      { UserID: 'RP102', ActivityType: 'USER_LOGIN', IPAddress: '49.1.1.3', Timestamp: '2026-12-20T11:10:00.000Z' },
    ],
    [{ UserID: 'RP101', Name: 'Suspicious Student', Email: 's@test.com', Batch: 'SSC', Status: 'active' }],
    24,
    now,
  );
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].userId, 'RP101');
  assert.equal(alerts[0].riskLevel, 'High');
  assert.equal(alerts[0].distinctIpCount, 4);
  assert.equal(alerts[0].sessionConflicts, 2);
});

test('Staff accountability summary aggregates today vs 7-day staff audit actions', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');
  const summary = summarizeStaffAccountability(
    [
      { UserID: 'ADM1', UserName: 'Amit Staff', UserRole: 'admin', ActivityType: 'FEE_PAYMENT_VERIFIED', Timestamp: '2026-12-23T09:00:00.000Z' },
      { UserID: 'ADM1', UserName: 'Amit Staff', UserRole: 'admin', ActivityType: 'FEEDBACK_REPLY', Timestamp: '2026-12-22T15:00:00.000Z' },
      { UserID: 'ADM2', UserName: 'Riya Staff', UserRole: 'superadmin', ActivityType: 'ADMIN_UPLOAD_MATERIAL', Timestamp: '2026-12-23T08:00:00.000Z' },
      { UserID: 'STU1', UserName: 'Regular Student', UserRole: 'user', ActivityType: 'TEST_SAVED', Timestamp: '2026-12-23T10:00:00.000Z' },
    ],
    now,
  );
  assert.equal(summary.weekTotal, 3);
  assert.equal(summary.todayTotal, 2);
  assert.equal(summary.actors.length, 2);
  assert.equal(summary.actors[0].categories.feesAndOrders + summary.actors[0].categories.supportAndFeedback >= 1, true);
  const consent = buildPolicyConsentRecord('2026-12-23T12:00:00.000Z');
  assert.equal(consent.termsAccepted, true);
  assert.equal(consent.refundPolicyAccepted, true);
});

test('Multi-branch franchise and hardware device binding code were removed completely (not hidden)', () => {
  const checkFiles = [
    'src/templates/views/admin.html',
    'src/features/adminPanel.js',
    'src/features/apiAndCore.js',
    'src/utils/rbac.ts',
    'backend/Code.gs',
  ];
  for (const file of checkFiles) {
    const content = readText(file);
    assert.doesNotMatch(content, /\bFRANCHISE_BRANCHES\b/);
    assert.doesNotMatch(content, /\bsaveFranchiseBranches\b/);
    assert.doesNotMatch(content, /\bdeviceBindingStrict\b/);
    assert.doesNotMatch(content, /\bboundDeviceId\b/);
    assert.doesNotMatch(content, /admin-enterprise-branches-panel/);
    assert.doesNotMatch(content, /admin-enterprise-franchise/);
  }
});

test('All 6 explicit user exceptions remain active in code', () => {
  const adminHtml = readText('src/templates/views/admin.html');
  const adminJs = readText('src/features/adminPanel.js');
  const booksHtml = readText('src/templates/views/books.html');
  const bookJs = readText('src/features/bookStore.js');
  const dashJs = readText('src/features/dashboardAndProfile.js');
  const feeJs = readText('src/features/feesAndBilling.js');
  const gs = readText('backend/Code.gs');

  // 1. Bulk CSV Onboarding
  assert.match(adminHtml, /id="admin-enterprise-onboarding-panel"/);
  assert.match(adminJs, /bulkOnboardStudentsCsv/);
  // 2. Physical Book Orders & Shipping
  assert.match(booksHtml, /book/i);
  assert.match(bookJs, /submitBookOrder/);
  // 3. 1 Active Session at a Time
  assert.match(gs, /ACTIVE_SESS_/);
  assert.match(gs, /activeSessionToken/);
  // 4. Physical Shorthand Pad Photo Uploads
  assert.match(gs, /SHORTHAND_PADS/);
  assert.match(gs, /uploadShorthandPad/);
  // 5. Parent / Guardian Details
  assert.match(gs, /saveParentDetails/);
  assert.match(dashJs, /saveParentDetails/);
  // 6. Manual Payment Checking
  assert.match(feeJs, /submitStudentFeeUtrPayment/);
  assert.match(feeJs, /adminVerifyFeePayment/);
  assert.match(gs, /verifyFeePayment/);
});

test('Server payment gateway & webhook routes enforce timingSafeEqual HMAC verification and Code.gs parses cleanly', () => {
  const serverCode = readText('server.ts');
  assert.match(serverCode, /app\.get\('\/api\/payment-gateway\/config'/);
  assert.match(serverCode, /app\.post\('\/api\/payment-gateway\/create-order'/);
  assert.match(serverCode, /app\.post\('\/api\/payment-gateway\/verify'/);
  assert.match(serverCode, /app\.post\('\/api\/payment-webhook'/);
  assert.match(serverCode, /express\.raw\(\{\s*type:\s*'application\/json'/);
  assert.match(serverCode, /crypto\.timingSafeEqual/);

  const gsCode = readText('backend/Code.gs');
  assert.doesNotThrow(() => new Function(gsCode));
});
