import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import {
  lookupCityStateByPincode,
  buildThermalShippingLabelsHtml,
  computeRtoReasonBreakdown,
  computeBundleSavingsBadge,
  resolveIndianFyRange,
  buildFyBookAccountantCsv,
  buildStreakCertificatePrintHtml,
  checkHolidayDispatchStatus,
  computeBatchRevenueAndBookAttachSummary,
  buildFollowUpQueueItems,
  computeMetronomeIntervalMs,
  pruneStaleLocalStorageEntries,
} from './finalOpsPack.ts';
import { compressPaymentProofFile } from './paymentProof.ts';
import { buildCourierPackingSlipHtml } from './bookShipping.ts';
import { ADMIN_AND_ABOVE_ACTIONS } from './rbac.ts';

test('lookupCityStateByPincode resolves known 3-digit cities & 2-digit states', () => {
  const patna = lookupCityStateByPincode('800001');
  assert.equal(patna.found, true);
  assert.equal(patna.city, 'Patna');
  assert.equal(patna.state, 'Bihar');

  const kerala = lookupCityStateByPincode('682001');
  assert.equal(kerala.found, true);
  assert.equal(kerala.city, '');
  assert.equal(kerala.state, 'Kerala');

  const bad = lookupCityStateByPincode('00123');
  assert.equal(bad.found, false);
});

test('buildThermalShippingLabelsHtml & buildCourierPackingSlipHtml include 360° unboxing cover & escape XSS', () => {
  const html = buildThermalShippingLabelsHtml([
    {
      orderId: 'ORD-101',
      shippingName: '<script>alert(1)</script>Aman',
      shippingPhone: '9876543210',
      shippingAddress: 'Kankarbagh Main Rd',
      pincode: '800020',
      bookTitle: 'SSC Steno Vol 1',
      weightGrams: 450,
    },
  ]);
  assert.match(html, /PREPAID BOOK PARCEL/);
  assert.match(html, /360° unboxing video/i);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);

  const slip = buildCourierPackingSlipHtml({
    orderId: 'ORD-101',
    shippingName: 'Aman',
    shippingAddress: 'Patna',
    pincode: '800001',
    bookTitle: 'Book',
  });
  assert.match(slip, /Record 360° unboxing video/i);
  assert.match(slip, /COD ₹0/i);
});

test('computeRtoReasonBreakdown classifies RTO/Rejected/Cancelled buckets cleanly', () => {
  const out = computeRtoReasonBreakdown([
    { status: 'DELIVERED', adminNote: 'wrong address ignored because delivered' },
    { status: 'RTO', adminNote: 'Wrong address / incomplete pin' },
    { status: 'RTO', adminNote: 'Buyer refused parcel' },
    { status: 'CANCELLED', adminNote: '' },
    { status: 'REJECTED', adminNote: 'UTR mismatch' },
  ]);
  const byReason = Object.fromEntries(out.map((r) => [r.reason, r.count]));
  assert.equal(byReason['Wrong / Incomplete Address'], 1);
  assert.equal(byReason['Buyer Refused Parcel'], 1);
  assert.equal(byReason['Student Cancelled'], 1);
  assert.equal(byReason['Payment / UTR Mismatch'], 1);
});

test('computeBundleSavingsBadge calculates combo savings accurately', () => {
  const res = computeBundleSavingsBadge(300, 200, 400);
  assert.equal(res.hasComboSavings, true);
  assert.equal(res.sumPrice, 500);
  assert.equal(res.savedInr, 100);
  assert.equal(res.savedPct, 20);

  const none = computeBundleSavingsBadge(200, 0, 200);
  assert.equal(none.hasComboSavings, false);
});

test('resolveIndianFyRange & buildFyBookAccountantCsv filter Apr-Mar, strip PII & sanitize CSV formulas', () => {
  const r = resolveIndianFyRange('2025-26');
  assert.equal(r.startYmd, '2025-04-01');
  assert.equal(r.endYmd, '2026-03-31');

  const orders = [
    {
      createdAt: '2025-05-12T10:00:00Z',
      invoiceNumber: 'INV-1',
      orderId: 'ORD-1',
      status: 'DELIVERED',
      formatChosen: 'physical',
      bookTitle: '=cmd("calc")',
      shippingName: 'Ravi Kumar',
      shippingPhone: '9876500000',
      pincode: '800001',
      amountPaid: 299,
      discountAmount: 20,
      paymentRef: 'UTR123456',
    },
    {
      createdAt: '2025-02-01T10:00:00Z', // Previous FY 2024-25 -> excluded
      invoiceNumber: 'INV-OLD',
      orderId: 'ORD-OLD',
      status: 'DELIVERED',
      formatChosen: 'physical',
      bookTitle: 'Old Book',
      pincode: '110001',
      amountPaid: 199,
    },
  ];

  const redactedCsv = buildFyBookAccountantCsv(orders, '2025-26', true);
  assert.doesNotMatch(redactedCsv, /Ravi Kumar/);
  assert.doesNotMatch(redactedCsv, /9876500000/);
  assert.doesNotMatch(redactedCsv, /INV-OLD/);
  assert.match(redactedCsv, /'=cmd\(/);
  assert.match(redactedCsv, /HSN 4901/);

  const fullCsv = buildFyBookAccountantCsv(orders, '2025-26', false);
  assert.match(fullCsv, /Ravi Kumar/);
});

test('buildStreakCertificatePrintHtml escapes XSS and formats metrics', () => {
  const html = buildStreakCertificatePrintHtml({
    studentName: '<img src=x onerror=alert(1)>Priya',
    batch: 'SSC-A',
    streakDays: 21,
    avgWpm: 94.6,
    avgAccuracy: 98.2,
    monthLabel: 'December 2026',
  });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /21 Days/);
  assert.match(html, /95 WPM/);
  assert.match(html, /98%/);
});

test('checkHolidayDispatchStatus matches todayYmd cleanly', () => {
  const hit = checkHolidayDispatchStatus(
    [{ date: '2026-10-20', title: 'Diwali Break' }],
    '2026-10-20',
  );
  assert.equal(hit.isHoliday, true);
  assert.equal(hit.title, 'Diwali Break');

  const miss = checkHolidayDispatchStatus([{ date: '2026-10-20', title: 'Diwali' }], '2026-10-21');
  assert.equal(miss.isHoliday, false);
});

test('computeBatchRevenueAndBookAttachSummary & buildFollowUpQueueItems compute unit economics & WA queue', () => {
  const now = new Date('2026-06-10T10:00:00Z').getTime();
  const users = [
    { userId: 'u1', name: 'Neha', batch: 'Batch-A', mobile: '+91 9876543210', enrollmentValidUntil: '2026-06-12' },
    { userId: 'u2', name: 'Rohan', batch: 'Batch-A', mobile: '9123456789', enrollmentValidUntil: '2026-08-30' },
    { userId: 'u3', name: 'Staff', role: 'admin', batch: 'Batch-A', mobile: '9999988888', enrollmentValidUntil: '2026-06-11' },
  ];
  const fees = [
    { userId: 'u1', status: 'APPROVED', amount: 1200 },
    { userId: 'u2', status: 'PENDING', amount: 1200 },
  ];
  const orders = [
    { userId: 'u1', status: 'DELIVERED', amountPaid: 350 },
    { userId: 'u2', status: 'CANCELLED', amountPaid: 350 },
  ];
  const summary = computeBatchRevenueAndBookAttachSummary(users, fees, orders);
  assert.equal(summary.length, 1);
  assert.equal(summary[0].students, 2);
  assert.equal(summary[0].feeRevenueInr, 1200);
  assert.equal(summary[0].bookBuyers, 1);
  assert.equal(summary[0].attachRatePct, 50);

  const queue = buildFollowUpQueueItems(users, now);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].userId, 'u1');
  assert.match(queue[0].waUrl, /^https:\/\/wa\.me\/919876543210\?text=/);
});

test('computeMetronomeIntervalMs clamps BPM & pruneStaleLocalStorageEntries removes only expired drafts', () => {
  assert.equal(computeMetronomeIntervalMs(60), 1000);
  assert.equal(computeMetronomeIntervalMs(10), 1500); // clamped to 40 BPM -> 1500ms
  assert.equal(computeMetronomeIntervalMs(300), Math.round(60000 / 180));

  const now = Date.now();
  const data = new Map<string, string>([
    ['rp_draft_old', JSON.stringify({ savedAt: now - 40 * 86400000 })],
    ['rp_cache_fresh', JSON.stringify({ ts: now - 2 * 86400000 })],
    ['steno_user', JSON.stringify({ savedAt: now - 90 * 86400000 })], // protected user key!
  ]);
  const fakeStorage = {
    get length() { return data.size; },
    key(i: number) { return Array.from(data.keys())[i] ?? null; },
    getItem(k: string) { return data.get(k) ?? null; },
    removeItem(k: string) { data.delete(k); },
  };
  const removed = pruneStaleLocalStorageEntries(fakeStorage, now, 30);
  assert.equal(removed, 1);
  assert.equal(data.has('rp_draft_old'), false);
  assert.equal(data.has('rp_cache_fresh'), true);
  assert.equal(data.has('steno_user'), true);
});

test('compressPaymentProofFile rejects spoofed PDF magic bytes disguised as PNG', async () => {
  const spoofedPdf = new Blob(
    [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0, 0, 0, 0, 0, 0, 0])],
    { type: 'image/png' },
  );
  const res = await compressPaymentProofFile(spoofedPdf);
  assert.equal(res.ok, false);
  assert.match(String(res.reason || ''), /PNG, JPEG, or WebP/i);
});

test('RBAC & server.ts proxy map include getBookRestockInterest + getDispatchPauseNotice', () => {
  assert.equal(ADMIN_AND_ABOVE_ACTIONS.has('getBookRestockInterest'), true);
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.match(serverSrc, /getBookRestockInterest\s*:/);
  assert.match(serverSrc, /getDispatchPauseNotice\s*:/);
  assert.match(serverSrc, /getSheetCellBudget\s*:/);
});

test('backend/Code.gs coupon evaluation handles format scope, expiry, maxUses & percent math via Node vm', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  const normMatch = codeGs.match(/function normalizeBookCouponFormatScopeServer_[\s\S]*?\n\}/);
  const evalMatch = codeGs.match(/function evaluateBookCouponServer_[\s\S]*?\n\}/);
  assert.ok(normMatch && evalMatch, 'Coupon helper functions must exist in backend/Code.gs');

  const sandbox: Record<string, unknown> = {
    Utilities: {
      formatDate: () => '2026-06-15',
    },
    DbConnectionManager: {
      getTimeZone: () => 'Asia/Kolkata',
    },
  };
  vm.runInNewContext(`${normMatch[0]}\n${evalMatch[0]}`, sandbox);
  const evaluate = sandbox.evaluateBookCouponServer_ as (
    coupons: unknown[],
    rawCode: string,
    bookId: string,
    baseAmount: number,
    formatType: string,
  ) => Record<string, unknown>;

  const coupons = [
    { code: 'PRINT20', discountType: 'PERCENT', value: 20, formatScope: 'PHYSICAL', minAmount: 200, maxUses: 10, usedCount: 2, active: true, validUntil: '2026-12-31', appliesTo: 'ALL', targetBookIds: [] },
    { code: 'EXPIRED', discountType: 'FLAT', value: 50, formatScope: 'BOTH', minAmount: 0, maxUses: 0, usedCount: 0, active: true, validUntil: '2026-01-01', appliesTo: 'ALL', targetBookIds: [] },
    { code: 'MAXED', discountType: 'FLAT', value: 50, formatScope: 'BOTH', minAmount: 0, maxUses: 5, usedCount: 5, active: true, validUntil: '', appliesTo: 'ALL', targetBookIds: [] },
  ];

  const okPhys = evaluate(coupons, 'print20', 'B1', 500, 'physical');
  assert.equal(okPhys.valid, true);
  assert.equal(okPhys.discountAmount, 100);
  assert.equal(okPhys.netAmount, 400);

  const wrongFmt = evaluate(coupons, 'PRINT20', 'B1', 500, 'virtual');
  assert.equal(wrongFmt.valid, false);

  const exp = evaluate(coupons, 'EXPIRED', 'B1', 500, 'physical');
  assert.equal(exp.valid, false);

  const maxed = evaluate(coupons, 'MAXED', 'B1', 500, 'physical');
  assert.equal(maxed.valid, false);
});

test('GitHub Pages build chain, manifest Track Order shortcut & smoke script exist', () => {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
  assert.match(String(pkg.scripts.build || ''), /postbuild-gh-pages\.mjs/);
  assert.equal(typeof pkg.scripts['test:gas-smoke'], 'string');

  const manifest = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.json'), 'utf8'));
  assert.equal(manifest.shortcuts.length >= 4, true);
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'scripts/smoke-test-gas.mjs')));
});

test('deep audit regressions: unified shortcuts, shared exam goal key, real book refresh & timer cleanup', () => {
  const masterSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/masterOpsPack.ts'), 'utf8');
  const completeSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/completeOpsPack.ts'), 'utf8');
  const bookSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/redesign-2026.css'), 'utf8');

  // Shared exam name key between completeOpsPack.ts and masterOpsPack.ts
  assert.match(masterSrc, /const EXAM_NAME_KEY = 'rp_target_exam_name_v1';/);
  assert.match(completeSrc, /const EXAM_NAME_KEY = 'rp_target_exam_name_v1';/);

  // No duplicate global shortcut / focus-mode collision or dead renderAdminBookOrders call
  assert.doesNotMatch(masterSrc, /renderAdminBookOrders/);
  assert.doesNotMatch(masterSrc, /ev\.key\.toLowerCase\(\) === 'k'/);
  assert.doesNotMatch(masterSrc, /ev\.key\.toLowerCase\(\) === 'f'/);
  assert.doesNotMatch(masterSrc, /ev\.key === '\?'/);
  assert.match(masterSrc, /syncAdminBookOrderStatusLocal/);
  assert.match(masterSrc, /getWeakOutlinesVault/);
  assert.match(masterSrc, /setSyncedTargetWpmPace/);

  // Real sync helper & 45KB cover fallback guard exist in bookStore.js
  assert.match(bookSrc, /window\.syncAdminBookOrderStatusLocal\s*=/);
  assert.match(bookSrc, /window\.refreshAdminBookOrdersUi\s*=/);
  assert.match(bookSrc, /rawUrl\.length > 45000/);

  // No thick left border on countdown card and side-by-side book preview CTA row exists
  const cardRule = cssSrc.match(/\.rp-exam-countdown-card\s*\{[^}]*\}/)?.[0] || '';
  assert.doesNotMatch(cardRule, /border-left\s*:/);
  assert.match(cssSrc, /\.rp-book-preview-cta-row\s*\{/);
  assert.match(cssSrc, /\.rp-ec-tools-tray/);
  assert.match(cssSrc, /\.rp-bot-more-tray/);
});

