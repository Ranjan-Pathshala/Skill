import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  computeShippingSlabByPincode,
  validateCourierAwbFormat,
  buildGroupedPickListByBook,
  formatPickListText,
  buildMissingParcelClaimLetter,
  formatBookInvoiceTaxNotice,
  buildItemizedCartInvoiceHtml,
  computeNextSrsReview,
  filterDueSrsWords,
  buildStenoRulingGridPrintHtml,
  computeTypingKeyErrorHeatmap,
  buildStudentProgressCsv,
  buildCbtBookmarkedQuestionsPrintHtml,
  computeExamReadinessScore,
  computePendingUtrAging,
  findDuplicateStudents,
  computeAdminDailyActionSummary,
  CANNED_HELPDESK_REPLIES,
  BROADCAST_TEMPLATES,
  validateProofImageBytes,
  checkImageSizeWarning,
  normalizeAndValidateUtr,
  estimateSheetCellBudget,
} from './masterOpsPack.ts';
import { SUPERADMIN_ONLY_ACTIONS, ADMIN_AND_ABOVE_ACTIONS } from './rbac.ts';

test('computeShippingSlabByPincode calculates local, metro, remote, and weight slabs', () => {
  assert.equal(computeShippingSlabByPincode('123', 400).validPin, false);
  const local = computeShippingSlabByPincode('800001', 450);
  assert.equal(local.zone, 'LOCAL');
  assert.equal(local.shippingFeeInr, 40);
  const heavyMetro = computeShippingSlabByPincode('110001', 1200);
  assert.equal(heavyMetro.zone, 'METRO');
  assert.equal(heavyMetro.shippingFeeInr, 55 + 2 * 30);
  const remoteFree = computeShippingSlabByPincode('799001', 400, { freeAboveInr: 499, orderSubtotalInr: 1000 });
  assert.equal(remoteFree.zone, 'REMOTE');
  assert.ok(remoteFree.shippingFeeInr > 0);
  const stdFree = computeShippingSlabByPincode('302001', 400, { freeAboveInr: 499, orderSubtotalInr: 600 });
  assert.equal(stdFree.shippingFeeInr, 0);
});

test('validateCourierAwbFormat validates India Post, Delhivery, DTDC, and Blue Dart AWBs', () => {
  assert.equal(validateCourierAwbFormat('India Post', 'ee123456789in').valid, true);
  assert.equal(validateCourierAwbFormat('India Post', '12345').valid, false);
  assert.equal(validateCourierAwbFormat('Delhivery', '1234567890123').valid, true);
  assert.equal(validateCourierAwbFormat('DTDC', 'D12345678').valid, true);
  assert.equal(validateCourierAwbFormat('Blue Dart', '123456789').valid, true);
});

test('buildGroupedPickListByBook aggregates multi-book cart orders accurately', () => {
  const orders = [
    {
      orderId: 'ORD-1',
      status: 'APPROVED',
      formatChosen: 'physical',
      bookId: 'B1',
      bookTitle: 'Kailash Chandra Vol 1',
      itemsJson: JSON.stringify([
        { bookId: 'B1', title: 'Kailash Chandra Vol 1', formatType: 'physical', qty: 2 },
        { bookId: 'B2', title: 'Dictation Master', formatType: 'virtual', qty: 1 },
      ]),
    },
    {
      orderId: 'ORD-2',
      status: 'APPROVED',
      formatChosen: 'physical',
      bookId: 'B1',
      bookTitle: 'Kailash Chandra Vol 1',
    },
    {
      orderId: 'ORD-3',
      status: 'PENDING',
      formatChosen: 'physical',
      bookId: 'B3',
      bookTitle: 'Ignored Pending',
    },
  ];
  const rows = buildGroupedPickListByBook(orders);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].qty, 3);
  const txt = formatPickListText(orders);
  assert.match(txt, /3x\s+Kailash Chandra Vol 1/);
});

test('buildMissingParcelClaimLetter and invoice helpers escape XSS and handle tax notices', () => {
  const letter = buildMissingParcelClaimLetter({
    orderId: 'BK-99',
    courierPartner: 'India Post',
    trackingNumber: 'EE123456789IN',
    shippingName: 'Aarav',
    pincode: '800001',
    amountPaid: 350,
  });
  assert.match(letter, /EE123456789IN/);
  assert.match(formatBookInvoiceTaxNotice({ gstEnabled: false }), /non-GST/i);
  assert.match(formatBookInvoiceTaxNotice({ gstEnabled: true, gstin: '10ABCDE1234F1Z5' }), /10ABCDE1234F1Z5/);

  const html = buildItemizedCartInvoiceHtml({
    orderId: 'BK-100',
    invoiceNumber: 'INV-100',
    userName: '<script>alert(1)</script>',
    shippingAddress: 'Patna',
    bookTitle: '<b>Test</b>',
    formatChosen: 'combo',
    amountPaid: 450,
    discountAmount: 50,
    couponCode: 'SAVE50',
  });
  assert.equal(html.includes('<script>'), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /SAVE50/);
});

test('SRS scheduling, steno ruling grid, typing heatmap, CSV & bookmarks print work safely', () => {
  const now = 1_700_000_000_000;
  const good1 = computeNextSrsReview({ word: 'administration', intervalDays: 1, reps: 0, nextReviewAt: now - 1000 }, 'good', now);
  assert.equal(good1.reps, 1);
  assert.ok(good1.nextReviewAt > now);
  const again = computeNextSrsReview(good1, 'again', now);
  assert.equal(again.reps, 0);
  const due = filterDueSrsWords([good1, again], now + 86400_000);
  assert.ok(due.length >= 1);

  const gridHtml = buildStenoRulingGridPrintHtml({ title: 'Grid <x>', studentName: 'Riya', lineCount: 12 });
  assert.equal(gridHtml.includes('<x>'), false);
  assert.equal((gridHtml.match(/rp-steno-rule-line/g) || []).length, 12);

  const heat = computeTypingKeyErrorHeatmap('hello world', 'hxllo wxrld');
  assert.ok(heat.some((h) => h.key === 'e' && h.errors === 1));

  const csv = buildStudentProgressCsv([{ date: '2026-12-01', mode: 'Typing', wpm: 45, accuracy: 96, title: '=CMD()' }]);
  assert.match(csv, /'=CMD\(\)/);

  const mcqHtml = buildCbtBookmarkedQuestionsPrintHtml([{ question: 'Q1 <img src=x onerror=alert(1)>', correctAnswer: 'B', section: 'GK' }], 'Ankit');
  assert.equal(mcqHtml.includes('<img'), false);
});

test('readiness score, UTR aging, duplicate scanner, daily summary, templates, image bytes, and cell budget', () => {
  const rd = computeExamReadinessScore({ avgAccuracy: 95, avgWpm: 100, targetWpm: 100 });
  assert.equal(rd.band, 'Ready');
  assert.ok(rd.score >= 85);

  const now = 1_700_000_000_000;
  const aging = computePendingUtrAging(
    [{ status: 'PENDING', createdAt: new Date(now - 2 * 3600_000).toISOString() }],
    [
      { status: 'PENDING', createdAt: new Date(now - 30 * 3600_000).toISOString() },
      { status: 'PENDING', createdAt: new Date(now - 55 * 3600_000).toISOString() },
      { status: 'APPROVED', createdAt: new Date(now - 90 * 3600_000).toISOString() },
    ],
    now,
  );
  assert.equal(aging.under24h, 1);
  assert.equal(aging.from24to48h, 1);
  assert.equal(aging.over48h, 1);
  assert.equal(aging.totalPending, 3);

  const dups = findDuplicateStudents([
    { userId: 'U1', name: 'A', email: 'a@test.com', mobile: '9876543210' },
    { userId: 'U2', name: 'B', email: 'A@test.com', mobile: '9111111111' },
    { userId: 'U3', name: 'C', email: 'c@test.com', mobile: '9876543210' },
  ]);
  assert.equal(dups.length, 2);

  const sum = computeAdminDailyActionSummary([
    { timestamp: '2026-12-30T01:00:00Z', userId: 'admin1', action: 'approveOrder' },
    { timestamp: '2026-12-30T02:00:00Z', userId: 'admin1', action: 'verifyFee' },
    { timestamp: '2026-12-29T02:00:00Z', userId: 'admin2', action: 'old' },
  ], '2026-12-30');
  assert.equal(sum.length, 1);
  assert.equal(sum[0].actor, 'admin1');
  assert.equal(sum[0].count, 2);

  assert.ok(CANNED_HELPDESK_REPLIES.length >= 3);
  assert.ok(BROADCAST_TEMPLATES.length >= 2);

  const jpeg12 = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const png12 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const pdf12 = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0, 0, 0, 0]);
  assert.equal(validateProofImageBytes(jpeg12).ok, true);
  assert.equal(validateProofImageBytes(png12).mime, 'image/png');
  assert.equal(validateProofImageBytes(pdf12).ok, false);
  assert.equal(checkImageSizeWarning(600 * 1024).warn, true);
  assert.equal(checkImageSizeWarning(120 * 1024).warn, false);

  assert.equal(normalizeAndValidateUtr('111111111111').valid, false);
  assert.equal(normalizeAndValidateUtr('4123-4567-8901').normalized, '412345678901');

  const budget = estimateSheetCellBudget([{ name: 'USERS', rows: 1000, cols: 20 }]);
  assert.equal(budget.totalCells, 20000);
  assert.equal(budget.status, 'healthy');
});

test('Node vm executes backend isValidUtrServer_ directly from Code.gs and verifies RBAC parity', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const m = codeGs.match(/function isValidUtrServer_\(raw\)\s*\{[\s\S]*?\n\}/);
  assert.ok(m, 'isValidUtrServer_ must exist in backend/Code.gs');
  const ctx = vm.createContext({});
  vm.runInContext(m[0], ctx);
  assert.equal(vm.runInContext("isValidUtrServer_('4123-4567-8901')", ctx), true);
  assert.equal(vm.runInContext("isValidUtrServer_('000000000000')", ctx), false);
  assert.equal(vm.runInContext("isValidUtrServer_('ab')", ctx), false);

  assert.ok(SUPERADMIN_ONLY_ACTIONS.has('getSheetCellBudget'));
  assert.ok(ADMIN_AND_ABOVE_ACTIONS.has('getSheetCellBudget'));
  assert.ok(ADMIN_AND_ABOVE_ACTIONS.has('saveDispatchPauseNotice'));

  const writeMatch = codeGs.match(/var WRITE_ACTIONS = \{([\s\S]*?)\};/);
  assert.ok(writeMatch);
  assert.equal(writeMatch[1].includes("'createSpreadsheetBackup'"), false);
  assert.equal(writeMatch[1].includes("'editMyPendingBookOrderAddress'"), true);
  assert.equal(writeMatch[1].includes("'confirmMyBookOrderDelivery'"), true);
  assert.equal(writeMatch[1].includes("'saveDispatchPauseNotice'"), true);
  assert.equal(writeMatch[1].includes("'requestBookRestockNotify'"), true);
});
