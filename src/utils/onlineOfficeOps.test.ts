import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMyDutyQueueCounts,
  computeStaffOutputLedger,
  evaluatePeerApprovalRisk,
  isLiveTestBlindForHelper,
  evaluateStaffModeSession,
  isAdminTabAllowedForHelper,
  evaluateOfficeQuietWindow,
  buildDefaultSessionChecklist,
  buildMobileApprovalCardItems,
  buildBulkActionOwnerAlert,
  computeTwoPersonApprovalNotice,
  computeNeedsPublishQueue,
  evaluateExceptionAlert,
  evaluateLowStockBooks,
  buildPackingBenchRows,
  evaluateHelperExpiryNotice,
  computeQuietDayAutoSuggestion,
  buildCompactTrackHashUrl,
  scrubBlindLiveTestOverridesClient,
  STAFF_MODE_IDLE_TIMEOUT_MS,
} from './onlineOfficeOps.ts';

test('computeMyDutyQueueCounts classifies idle, light, and heavy days accurately', () => {
  const idle = computeMyDutyQueueCounts({});
  assert.equal(idle.mode, 'idle');
  assert.equal(idle.isQuietDay, true);
  assert.equal(idle.totalPending, 0);
  assert.match(idle.headline, /No duty right now/i);

  const light = computeMyDutyQueueCounts({ pendingFees: 2, openTickets: 1 });
  assert.equal(light.mode, 'light');
  assert.equal(light.isQuietDay, false);
  assert.equal(light.totalPending, 3);

  const heavy = computeMyDutyQueueCounts({ pendingFees: 6, pendingOrders: 4, pendingCopies: 3 });
  assert.equal(heavy.mode, 'heavy');
  assert.equal(heavy.totalPending, 13);
});

test('computeStaffOutputLedger counts completed actions by helper for selected month', () => {
  const logs = [
    { timestamp: '2026-12-10T10:00:00Z', actorName: 'Priya', action: 'verifyFeePayment', details: 'UTR approved' },
    { timestamp: '2026-12-11T10:00:00Z', actorName: 'Priya', action: 'updateBookOrderStatus', details: 'Shipped' },
    { timestamp: '2026-12-12T10:00:00Z', actorName: 'Aman', action: 'uploadMaterial', details: '100 WPM audio' },
    { timestamp: '2026-12-12T11:00:00Z', actorName: 'Aman', action: 'reviewShorthandPad', details: 'checked copy' },
    { timestamp: '2026-12-12T12:00:00Z', actorName: 'Aman', action: 'adminReplyFeedback', details: 'ticket solved' },
    { timestamp: '2026-11-28T10:00:00Z', actorName: 'Priya', action: 'verifyFeePayment', details: 'previous month' },
  ];
  const rows = computeStaffOutputLedger(logs, '2026-12');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].actorName, 'Aman');
  assert.equal(rows[0].totalActions, 3);
  assert.equal(rows[0].uploadsCount, 1);
  assert.equal(rows[0].copiesChecked, 1);
  assert.equal(rows[0].ticketsReplied, 1);
  assert.equal(rows[1].actorName, 'Priya');
  assert.equal(rows[1].totalActions, 2);
  assert.equal(rows[1].utrsVerified, 1);
  assert.equal(rows[1].ordersProcessed, 1);
});

test('evaluatePeerApprovalRisk blocks self-approval for helpers and flags peer accounts', () => {
  const selfBlocked = evaluatePeerApprovalRisk({
    callerId: 'u_1',
    callerRole: 'admin',
    targetOwnerId: 'U_1',
    itemLabel: 'fee payment',
  });
  assert.equal(selfBlocked.blocked, true);
  assert.equal(selfBlocked.level, 'self_blocked');

  const peer = evaluatePeerApprovalRisk({
    callerId: 'u_1',
    callerRole: 'admin',
    targetOwnerId: 'u_2',
    targetOwnerRole: 'admin',
    itemLabel: 'book order',
  });
  assert.equal(peer.blocked, false);
  assert.equal(peer.level, 'peer_helper');

  const owner = evaluatePeerApprovalRisk({
    callerId: 'sa_1',
    callerRole: 'superadmin',
    targetOwnerId: 'sa_1',
  });
  assert.equal(owner.blocked, false);
});

test('isLiveTestBlindForHelper locks upcoming contests from non-owner helpers until end time', () => {
  const future = new Date(Date.now() + 3600000).toISOString();
  const past = new Date(Date.now() - 3600000).toISOString();

  assert.equal(
    isLiveTestBlindForHelper({ blindUntilEnd: true, endTime: future }, 'admin').blind,
    true,
  );
  assert.equal(
    isLiveTestBlindForHelper({ blindUntilEnd: true, endTime: future }, 'superadmin').blind,
    false,
  );
  assert.equal(
    isLiveTestBlindForHelper({ blindUntilEnd: true, endTime: past }, 'admin').blind,
    false,
  );
});

test('evaluateStaffModeSession expires after 2 hours idle', () => {
  const base = 1_700_000_000_000;
  const fresh = evaluateStaffModeSession(base, base + 30 * 60 * 1000);
  assert.equal(fresh.expired, false);
  assert.equal(fresh.remainingMins, 90);

  const stale = evaluateStaffModeSession(base, base + STAFF_MODE_IDLE_TIMEOUT_MS + 1000);
  assert.equal(stale.expired, true);
  assert.equal(stale.remainingMins, 0);
});

test('isAdminTabAllowedForHelper hides system tabs from student-helpers', () => {
  assert.equal(isAdminTabAllowedForHelper('power-suite', 'superadmin'), true);
  assert.equal(isAdminTabAllowedForHelper('power-suite', 'admin'), false);
  assert.equal(isAdminTabAllowedForHelper('subtabs', 'admin'), false);
  assert.equal(isAdminTabAllowedForHelper('evaluation', 'admin'), false);
  assert.equal(isAdminTabAllowedForHelper('logs', 'admin'), false);
  assert.equal(isAdminTabAllowedForHelper('banner', 'admin'), false);
  assert.equal(isAdminTabAllowedForHelper('fees', 'admin', ['fees', 'books']), true);
  assert.equal(isAdminTabAllowedForHelper('content', 'admin', ['fees', 'books']), false);
});

test('quiet window, checklist, mobile approval cards & bulk alerts behave correctly', () => {
  assert.equal(evaluateOfficeQuietWindow({ enabled: false }).active, false);
  assert.match(
    evaluateOfficeQuietWindow({ enabled: true, nextReplyText: 'Tomorrow 10 AM' }).message,
    /Tomorrow 10 AM/,
  );

  const list = buildDefaultSessionChecklist(['clear-utrs']);
  assert.equal(list.find((x) => x.id === 'clear-utrs')?.done, true);
  assert.equal(list.find((x) => x.id === 'pack-books')?.done, false);

  const cards = buildMobileApprovalCardItems({
    feeRows: [
      {
        receiptNo: 'FEE-1',
        status: 'Pending',
        userId: 'u_self',
        studentName: 'Ravi',
        amount: 499,
        utr: '123456789012',
        proofUrl: 'https://example.com/proof.png',
        createdAt: new Date(Date.now() - 5 * 3600000).toISOString(),
      },
    ],
    bookOrders: [
      {
        orderId: 'ORD-9',
        status: 'PENDING',
        userId: 'u_peer',
        shippingName: 'Sita',
        amountPaid: 350,
        paymentRef: '987654321098',
        proofUrl: 'javascript:alert(1)',
        createdAt: new Date(Date.now() - 2 * 3600000).toISOString(),
      },
    ],
    callerId: 'u_self',
    callerRole: 'admin',
    staffUserIds: new Set(['u_peer']),
  });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].id, 'FEE-1');
  assert.equal(cards[0].risk.blocked, true);
  assert.equal(cards[0].proofUrl, 'https://example.com/proof.png');
  assert.equal(cards[1].proofUrl, '');
  assert.equal(cards[1].risk.level, 'peer_helper');

  assert.equal(
    buildBulkActionOwnerAlert({ actorName: 'Helper', actorRole: 'admin', kind: 'bulk_delete', count: 2 }).shouldAlert,
    false,
  );
  assert.equal(
    buildBulkActionOwnerAlert({ actorName: 'Helper', actorRole: 'admin', kind: 'bulk_delete', count: 5 }).shouldAlert,
    true,
  );
  assert.equal(
    buildBulkActionOwnerAlert({ actorName: 'Helper', actorRole: 'admin', kind: 'csv_export', count: 10 }).shouldAlert,
    true,
  );
  assert.equal(
    buildBulkActionOwnerAlert({ actorName: 'Owner', actorRole: 'superadmin', kind: 'csv_export', count: 10 }).shouldAlert,
    false,
  );
});

test('online-only wording cleanup, blindUntilEnd persistence, and UI wiring are intact', async () => {
  const fs = await import('node:fs');
  const adminHtml = fs.readFileSync('src/templates/views/admin.html', 'utf8');
  const mainTs = fs.readFileSync('src/main.ts', 'utf8');
  const codeGs = fs.readFileSync('backend/Code.gs', 'utf8');

  assert.equal(/Office \/ WFH \/ Hybrid/i.test(adminHtml), false);
  assert.equal(/YouTube \/ Drive https/i.test(adminHtml), false);
  assert.equal(/Move Drive proof files/i.test(adminHtml), false);
  assert.match(adminHtml, /My Duty/);
  assert.match(adminHtml, /Practice Streak/);
  assert.match(adminHtml, /Duty &amp; Output/);
  assert.match(mainTs, /initOnlineOfficeOps\(\)/);
  assert.match(codeGs, /blindUntilEnd/);
  assert.match(codeGs, /if \(valCallerId && uid && uid === valCallerId && valCallerRole !== 'superadmin'\) continue;/);
});

test('extended 12-item helpers cover two-person, drafts, alerts, stock, packing, expiry, quiet & blind scrub', () => {
  assert.equal(computeTwoPersonApprovalNotice({ callerRole: 'admin', targetIsStaff: true, kind: 'fee' }).requiresOwnerConfirm, true);
  assert.equal(computeTwoPersonApprovalNotice({ callerRole: 'admin', kind: 'refund', amountInr: 600 }).requiresOwnerConfirm, true);
  assert.equal(computeTwoPersonApprovalNotice({ callerRole: 'superadmin', targetIsStaff: true, kind: 'fee' }).requiresOwnerConfirm, false);

  const drafts = computeNeedsPublishQueue([
    { id: 'M1', title: 'Draft Dictation', status: 'draft', category: 'audio', uploadedBy: 'Aman' },
    { id: 'M2', title: 'Live Doc', status: 'published', category: 'pdf' },
  ]);
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].id, 'M1');

  const exc = evaluateExceptionAlert({ duplicateUtr: true, bulkDeleteCount: 4, totalPendingQueue: 12 });
  assert.equal(exc.shouldPingOwner, true);
  assert.equal(exc.reasons.length, 3);
  assert.equal(evaluateExceptionAlert({ bulkDeleteCount: 2, totalPendingQueue: 3 }).shouldPingOwner, false);

  const low = evaluateLowStockBooks([
    { bookId: 'B1', title: 'Vol 1', formatType: 'physical', stockQty: 0 },
    { bookId: 'B2', title: 'Vol 2', formatType: 'physical', stockQty: 3 },
    { bookId: 'B3', title: 'eBook', formatType: 'virtual', stockQty: 0 },
    { bookId: 'B4', title: 'Vol 4', formatType: 'physical', stockQty: 25 },
  ]);
  assert.equal(low.length, 2);
  assert.equal(low[0].status, 'out');
  assert.equal(low[1].status, 'low');

  const bench = buildPackingBenchRows([
    { orderId: 'O1', status: 'APPROVED', formatChosen: 'physical', shippingName: 'A', trackingNumber: '-', courierPartner: '-' },
    { orderId: 'O2', status: 'APPROVED', formatChosen: 'virtual', shippingName: 'B' },
    { orderId: 'O3', status: 'PACKED', formatChosen: 'physical', shippingName: 'C', trackingNumber: 'AWB1', courierPartner: 'India Post' },
  ]);
  assert.equal(bench.length, 2);
  assert.equal(bench[0].readyToShip, false);
  assert.equal(bench[1].readyToShip, true);

  const now = new Date('2026-12-30T10:00:00Z').getTime();
  assert.equal(evaluateHelperExpiryNotice('2027-01-02', now).showBanner, true);
  assert.equal(evaluateHelperExpiryNotice('2027-02-01', now).showBanner, false);

  assert.equal(computeQuietDayAutoSuggestion(['2026-12-28', '2026-12-29'], false).suggest, true);
  assert.equal(computeQuietDayAutoSuggestion(['2026-12-28', '2026-12-29'], true).suggest, false);

  assert.equal(
    buildCompactTrackHashUrl('https://rp.example/#old', 'ord-1', 'abc123'),
    'https://rp.example/#track=ORD-1&sig=abc123',
  );

  const future = new Date(Date.now() + 3600000).toISOString();
  const scrub = scrubBlindLiveTestOverridesClient(
    { id: 'T1', blindUntilEnd: true, endTime: future, customOverrides: { passageText: 'SECRET', speedWpm: 100 } },
    'admin',
  );
  assert.equal('passageText' in (scrub.customOverrides as Record<string, unknown>), false);
  assert.equal((scrub.customOverrides as Record<string, unknown>).speedWpm, 100);
});

test('12-item wiring covers blind toggle, legacy shift collapse, HMAC tracking, exception alerts & modals', async () => {
  const fs = await import('node:fs');
  const adminHtml = fs.readFileSync('src/templates/views/admin.html', 'utf8');
  const mediaJs = fs.readFileSync('src/features/mediaAndDictation.js', 'utf8');
  const opsTs = fs.readFileSync('src/features/onlineOfficeOps.ts', 'utf8');
  const codeGs = fs.readFileSync('backend/Code.gs', 'utf8');

  assert.match(adminHtml, /id="live-test-blind-until-end"/);
  assert.match(adminHtml, /class="rp-legacy-shift-details"/);
  assert.match(mediaJs, /live-test-blind-until-end/);
  assert.match(opsTs, /openDraftsPublishQueueModal/);
  assert.match(opsTs, /openPackingBenchModal/);
  assert.match(opsTs, /openHelperPrivacyRulesModal/);
  assert.match(opsTs, /rpBuildSignedTrackUrl/);
  assert.match(codeGs, /function sendOwnerExceptionAlert_/);
  assert.match(codeGs, /function computeOrderTrackSig_/);
  assert.match(codeGs, /trackSig/);
});
