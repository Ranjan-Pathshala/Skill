import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  COPY_CHECK_RUBRIC_TAGS,
  COPY_CLAIM_LOCK_MS,
  COPY_EDIT_LOCK_MS,
  CURRENT_STAFF_PLEDGE_VERSION,
  ONLINE_SUPPORT_HOURS_SUMMARY,
  canRestoreTrashItem,
  checkCopyClaimAccess,
  isConfidentialityPledgeCurrent,
  maskStudentPiiForRole,
  parseDutyGovernanceFlags,
  resolveUserMultiRoles,
  serializeDutyGovernanceFlags,
  summarizeTeamAccountability,
  validateOnlineMediaLinkBasic,
} from './teamDutyGovernance';
import { encodeAdminPermissionConfig, parseAdminPermissionConfig } from './permissions';

const ROOT = process.cwd();

test('Duty governance flags round-trip inside existing admin permission string without breaking subtabs', () => {
  const serialized = serializeDutyGovernanceFlags({
    dutyUploadStaff: true,
    dutyMonitorCopy: true,
    requireDraftApproval: true,
    allowStudentPii: false,
    dutyFreeAccess: true,
    dutyPaused: false,
  });
  assert.equal(serialized, 'DUTY_UPLOAD_STAFF=1;DUTY_MONITOR_COPY=1;REQUIRE_DRAFT_APPROVAL=1;DUTY_FREE_ACCESS=1');

  const encoded = encodeAdminPermissionConfig(
    ['content', 'outline-replies'],
    ['pdf', 'audio'],
    ['SSC-Steno'],
    { matAllowFree: true, matAllowMember: true, matMemberSections: 'ALL', matBatches: 'ALL' },
    serialized,
  );
  const parsedFlags = parseDutyGovernanceFlags(encoded);
  assert.equal(parsedFlags.dutyUploadStaff, true);
  assert.equal(parsedFlags.dutyMonitorCopy, true);
  assert.equal(parsedFlags.requireDraftApproval, true);
  assert.equal(parsedFlags.allowStudentPii, false);
  assert.equal(parsedFlags.dutyFreeAccess, true);
  assert.equal(parsedFlags.dutyPaused, false);

  // Existing parser still extracts subtabs cleanly
  const baseParsed = parseAdminPermissionConfig(encoded);
  assert.ok(Array.isArray(baseParsed.subtabs));
  assert.ok((baseParsed.subtabs as string[]).includes('content'));
  assert.ok((baseParsed.subtabs as string[]).includes('outline-replies'));

  // Missing flags default to false for backwards compatibility
  const defaults = parseDutyGovernanceFlags('content,books');
  assert.equal(defaults.dutyUploadStaff, false);
  assert.equal(defaults.dutyPaused, false);
});

test('Multi-role resolution supports Student + Staff Uploader + Batch Monitor on one login and keeps ALL roles ranked', () => {
  const dualStudent = resolveUserMultiRoles({
    userId: 'U-500',
    role: 'user',
    adminPermissions: 'DUTY_UPLOAD_STAFF=1;DUTY_MONITOR_COPY=1',
  });
  assert.equal(dualStudent.isStudent, true);
  assert.equal(dualStudent.isStaffUploader, true);
  assert.equal(dualStudent.isBatchMonitor, true);
  assert.equal(dualStudent.includedInRankings, true);
  assert.ok(dualStudent.dutyTags.includes('Staff Uploader'));
  assert.ok(dualStudent.dutyTags.includes('Batch Monitor'));
  assert.ok(dualStudent.dutyTags.includes('Student'));

  const pausedDual = resolveUserMultiRoles({
    userId: 'U-500',
    role: 'user',
    adminPermissions: 'DUTY_UPLOAD_STAFF=1;DUTY_MONITOR_COPY=1;DUTY_PAUSED=1',
  });
  assert.equal(pausedDual.isDutyPaused, true);
  assert.equal(pausedDual.isStaffUploader, false);
  assert.equal(pausedDual.isBatchMonitor, false);
  assert.equal(pausedDual.isStudent, true); // keeps studying!
  assert.equal(pausedDual.includedInRankings, true);

  const owner = resolveUserMultiRoles({ userId: 'U-1', role: 'superadmin' });
  assert.equal(owner.isSuperadmin, true);
  assert.equal(owner.includedInRankings, true);
});

test('Copy-check claim access blocks paused duties, self-check, active other-monitor lock, and expired 2h edit window', () => {
  const now = Date.UTC(2026, 11, 28, 10, 0, 0);

  assert.equal(
    checkCopyClaimAccess({ actorUserId: 'M1', actorDutyPaused: true, targetUserId: 'S1', nowMs: now }).code,
    'PAUSED',
  );
  assert.equal(
    checkCopyClaimAccess({ actorUserId: 'M1', actorEmail: 'm1@example.com', targetUserId: 'M1', nowMs: now }).code,
    'SELF_CHECK',
  );
  assert.equal(
    checkCopyClaimAccess({
      actorUserId: 'M2',
      targetUserId: 'S1',
      copyRecord: { claimedBy: 'M1', claimedAtMs: now - COPY_CLAIM_LOCK_MS + 60000 },
      nowMs: now,
    }).code,
    'CLAIMED_BY_OTHER',
  );
  // After 30 min lock expires, another monitor can claim
  assert.equal(
    checkCopyClaimAccess({
      actorUserId: 'M2',
      targetUserId: 'S1',
      copyRecord: { claimedBy: 'M1', claimedAtMs: now - COPY_CLAIM_LOCK_MS - 1000 },
      nowMs: now,
    }).allowed,
    true,
  );
  // After 2h post-review edit window, regular monitor cannot edit, Owner can
  assert.equal(
    checkCopyClaimAccess({
      actorUserId: 'M1',
      actorRole: 'admin',
      targetUserId: 'S1',
      copyRecord: { reviewStatus: 'REVIEWED', reviewedAtMs: now - COPY_EDIT_LOCK_MS - 5000 },
      nowMs: now,
    }).code,
    'EDIT_WINDOW_EXPIRED',
  );
  assert.equal(
    checkCopyClaimAccess({
      actorUserId: 'OWNER',
      actorRole: 'superadmin',
      targetUserId: 'S1',
      copyRecord: { reviewStatus: 'REVIEWED', reviewedAtMs: now - COPY_EDIT_LOCK_MS - 5000 },
      nowMs: now,
    }).allowed,
    true,
  );
});

test('PII masking, media link validator, confidentiality pledge, 30-day trash window, and accountability work cleanly', () => {
  const masked = maskStudentPiiForRole(
    { name: 'Rohan', email: 'rohan.kumar@example.com', mobile: '9876543210' },
    { isSuperadmin: false, allowPii: false },
  );
  assert.equal(masked.email, 'ro***@example.com');
  assert.equal(masked.mobile, '******3210');

  const unmasked = maskStudentPiiForRole(
    { name: 'Rohan', email: 'rohan.kumar@example.com', mobile: '9876543210' },
    { isSuperadmin: false, allowPii: true },
  );
  assert.equal(unmasked.email, 'rohan.kumar@example.com');

  assert.equal(validateOnlineMediaLinkBasic('').valid, false);
  assert.equal(validateOnlineMediaLinkBasic('ftp://bad.example.com').valid, false);
  const drive = validateOnlineMediaLinkBasic('https://drive.google.com/file/d/abc/view');
  assert.equal(drive.valid, true);
  assert.equal(drive.hostKind, 'drive');
  assert.ok(drive.warning.includes('Anyone with the link'));
  assert.equal(validateOnlineMediaLinkBasic('https://youtu.be/xyz').hostKind, 'youtube');
  assert.equal(validateOnlineMediaLinkBasic('https://meet.google.com/abc-defg-hij').hostKind, 'meet');

  assert.equal(isConfidentialityPledgeCurrent(null), false);
  assert.equal(isConfidentialityPledgeCurrent({ version: '2025.9', acceptedAt: '2026-01-01T00:00:00Z' }), false);
  assert.equal(isConfidentialityPledgeCurrent({ version: CURRENT_STAFF_PLEDGE_VERSION, acceptedAt: '2026-12-28T00:00:00Z' }), true);

  const now = Date.UTC(2026, 11, 28, 12, 0, 0);
  assert.equal(canRestoreTrashItem({ deletedAtMs: now - 10 * 86400000 }, now).restorable, true);
  assert.equal(canRestoreTrashItem({ deletedAtMs: now - 35 * 86400000 }, now).restorable, false);

  const rows = summarizeTeamAccountability({
    uploadLogs: [
      { actorId: 'U1', actorName: 'Amit', timestamp: '2026-12-25T10:00:00Z' },
      { actorId: 'U1', actorName: 'Amit', timestamp: '2026-12-26T10:00:00Z' },
    ],
    copyReviews: [
      { reviewerId: 'U2', reviewerName: 'Neha', reviewedAt: '2026-12-27T10:00:00Z' },
    ],
    nowMs: now,
  });
  assert.equal(rows[0].actorId, 'U1');
  assert.equal(rows[0].uploadsCount, 2);
  assert.equal(rows[1].copiesCheckedCount, 1);

  assert.ok(COPY_CHECK_RUBRIC_TAGS.length >= 6);
  assert.ok(ONLINE_SUPPORT_HOURS_SUMMARY.includes('Mon–Sat'));
});

test('User override invariants: physical books kept, owner permissions, no mode switcher, all roles ranked, and backend skips duty keys', () => {
  const booksHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/books.html'), 'utf8');
  const typingHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/typingtest.html'), 'utf8');
  const feedbackHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/feedback.html'), 'utf8');
  const modalsHtml = fs.readFileSync(path.join(ROOT, 'src/templates/modals/core-modals.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  const codeGs = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');

  // 1. Physical books & courier delivery kept
  assert.ok(booksHtml.includes('data-book-filter="physical"'));
  assert.ok(booksHtml.includes('Physical Copies'));
  assert.ok(booksHtml.includes('ONLINE COURIER DELIVERY'));

  // 2. Owner-only Section 6 duty controls present inside permissions modal
  assert.ok(modalsHtml.includes('id="superadmin-duty-governance-box"'));
  assert.ok(modalsHtml.includes('id="duty-flag-upload-staff"'));
  assert.ok(modalsHtml.includes('id="duty-flag-monitor-copy"'));
  assert.ok(modalsHtml.includes('id="duty-flag-allow-pii"'));
  assert.ok(modalsHtml.includes('id="duty-flag-paused"'));

  // 3. No mode switcher added anywhere in UI
  assert.ok(!adminHtml.toLowerCase().includes('mode switcher'));
  assert.ok(!modalsHtml.toLowerCase().includes('switch role mode'));

  // 4. Online wording updated cleanly
  assert.ok(typingHtml.includes('online exam terminals'));
  assert.ok(feedbackHtml.includes('id="help-online-support-hours-strip"'));
  assert.ok(adminHtml.includes('id="staff-shift-handover-card"'));
  assert.ok(adminHtml.includes('id="as-team-governance-card"'));

  // 5. Backend skips all 6 duty keys in parseAdminPermissionSubtabsServer_ and registers new handlers
  for (const key of [
    'DUTY_UPLOAD_STAFF=',
    'DUTY_MONITOR_COPY=',
    'REQUIRE_DRAFT_APPROVAL=',
    'ALLOW_STUDENT_PII=',
    'DUTY_FREE_ACCESS=',
    'DUTY_PAUSED=',
  ]) {
    assert.ok(codeGs.includes(key), `backend/Code.gs missing ${key}`);
  }
  assert.ok(codeGs.includes('function handleAcceptStaffConfidentialityPledge'));
  assert.ok(codeGs.includes('function handleClaimCopyForReview'));
  assert.ok(codeGs.includes('function handleReleaseCopyReviewClaim'));
  assert.ok(codeGs.includes('function handleGetTeamAccountabilitySummary'));

  // 6. Privacy invariant: owner/workspace emails never leak into frontend templates
  for (const html of [booksHtml, typingHtml, feedbackHtml, modalsHtml, adminHtml]) {
    assert.ok(!html.includes('ranjan21104@gmail.com'));
    assert.ok(!html.includes('2003aranjan@gmail.com'));
  }
});

test('Deep audit regression fixes: duty-only permissions, flag preservation, backend enforcement & real sheet columns', () => {
  // 1. Duty-only string in parseAdminPermissionConfig must NOT treat flag as subtab or elevate to ALL
  const dutyOnlyParsed = parseAdminPermissionConfig('DUTY_UPLOAD_STAFF=1;DUTY_MONITOR_COPY=1');
  assert.deepEqual(dutyOnlyParsed.subtabs, []);

  // 2. Mixed admin subtabs + duty flags still preserves subtabs cleanly
  const mixedParsed = parseAdminPermissionConfig('content,outline-replies;DUTY_PAUSED=1');
  assert.deepEqual(mixedParsed.subtabs, ['content', 'outline-replies']);

  const adminJs = fs.readFileSync(path.join(ROOT, 'src/features/adminPanel.js'), 'utf8');
  const serverTs = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  const codeGs = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');

  // 3. adminPanel.js preserves duty keys, uses real batchMonitorsMap & real Power Suite Trash Bin tool
  assert.ok(adminJs.includes('serializeDutyGovernanceFlags(parseDutyGovernanceFlags(baseRaw))'));
  assert.ok(!adminJs.includes('portalState.batchMonitors || null'));
  assert.ok(adminJs.includes("asJumpToSuiteTool('helpdesk-safety', 'Soft-Delete Trash Bin')"));
  assert.ok(!adminJs.includes('window.loadServerTrashBin'));

  // 4. server.ts invalidates shared Owner Accountability cache on pledge accept
  const sharedSection = serverTs.slice(serverTs.indexOf('const GAS_USER_SHARED_MUTATIONS'));
  assert.ok(sharedSection.includes("'acceptStaffConfidentialityPledge'"));

  // 5. backend/Code.gs enforces DUTY_PAUSED, REQUIRE_DRAFT_APPROVAL, verified actorId, claim/edit locks, and ACTIVITY_LOGS
  assert.ok(codeGs.includes('hasDutyOnlyKey ? {} : { __ALL__: true }'));
  assert.ok(codeGs.includes('OWNER_DRAFT_PUBLISH_AT_ISO'));
  assert.ok(codeGs.includes('userId: String(payload._verifiedUserId ||'));
  assert.ok(codeGs.includes('updDutyAccess.isPaused'));
  assert.ok(codeGs.includes("var padFound = false;"));
  assert.ok(codeGs.includes("var logs = getSheetData('ACTIVITY_LOGS') || [];"));
  assert.ok(codeGs.includes('pledgeByLow['));
  assert.ok(codeGs.includes('releaseCopyClaimQuietly_(padId)'));
  assert.ok(codeGs.includes('checkShorthandReviewGovernanceServer_('));
});

