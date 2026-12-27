import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeLiveSubmitJitterMs,
  computeBusyRetryWithJitterMs,
} from './offlineDraftQueue';
import {
  isBookOrderAddressLocked,
  summarizeMonthlyBookDispatch,
  buildMonthlyBookDispatchReportCsv,
} from './bookShipping';

test('computeLiveSubmitJitterMs bounds jitter safely and spreads values deterministically', () => {
  assert.equal(computeLiveSubmitJitterMs(5000, () => 0), 0);
  assert.equal(computeLiveSubmitJitterMs(5000, () => 0.5), 2500);
  assert.equal(computeLiveSubmitJitterMs(5000, () => 1.5), 5000);
  assert.equal(computeLiveSubmitJitterMs(99999, () => 1), 11999);
  assert.equal(computeLiveSubmitJitterMs(0, () => 0.5), 0);
});

test('computeBusyRetryWithJitterMs respects retryAfterMs and caps backoff at 15s', () => {
  assert.equal(computeBusyRetryWithJitterMs(800, 0, () => 0), 900);
  assert.equal(computeBusyRetryWithJitterMs(800, 2500, () => 0.5), 3100);
  assert.equal(computeBusyRetryWithJitterMs(20000, 20000, () => 0.9), 15000);
});

test('isBookOrderAddressLocked locks address edits once packed or dispatched', () => {
  assert.equal(isBookOrderAddressLocked('PENDING'), false);
  assert.equal(isBookOrderAddressLocked('APPROVED'), false);
  assert.equal(isBookOrderAddressLocked('PACKED'), true);
  assert.equal(isBookOrderAddressLocked('SHIPPED'), true);
  assert.equal(isBookOrderAddressLocked('IN_TRANSIT'), true);
  assert.equal(isBookOrderAddressLocked('DELIVERED'), true);
  assert.equal(isBookOrderAddressLocked('RTO'), true);
  assert.equal(isBookOrderAddressLocked('REFUNDED'), true);
});

test('summarizeMonthlyBookDispatch and buildMonthlyBookDispatchReportCsv compute totals and escape formulas', () => {
  const orders = [
    {
      OrderID: 'BK-1',
      CreatedAt: '2026-12-10T10:00:00Z',
      UserName: '=SUM(A1:A2)',
      UserMobile: '9876543210',
      BookTitle: 'Pitman Volume 1',
      FormatChosen: 'physical',
      AmountPaid: 350,
      PaymentRef: 'UTR123456',
      Status: 'SHIPPED',
      CourierPartner: 'India Post',
      TrackingNumber: 'EE123456789IN',
      City: 'Patna',
      Pincode: '800001',
    },
    {
      OrderID: 'BK-2',
      CreatedAt: '2026-12-12T10:00:00Z',
      UserName: 'Priya',
      BookTitle: 'Speed Dictation Book',
      FormatChosen: 'combo',
      AmountPaid: 500,
      Status: 'RTO',
    },
    {
      OrderID: 'BK-3',
      CreatedAt: '2026-11-28T10:00:00Z',
      UserName: 'Old Month',
      BookTitle: 'Ignored',
      FormatChosen: 'physical',
      AmountPaid: 200,
      Status: 'DELIVERED',
    },
  ];

  const summary = summarizeMonthlyBookDispatch(orders, '2026-12');
  assert.equal(summary.totalOrders, 2);
  assert.equal(summary.physicalOrders, 2);
  assert.equal(summary.shippedCount, 1);
  assert.equal(summary.rtoCount, 1);
  assert.equal(summary.totalRevenueInr, 850);

  const csv = buildMonthlyBookDispatchReportCsv(orders, '2026-12');
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'), 'Formula injection characters must be neutralized in CSV');
  assert.ok(csv.includes('SUMMARY (2026-12)'));
  assert.ok(!csv.includes('Old Month'), 'Other months must be excluded from month-filtered dispatch CSV');
});

test('vite.config.ts splits monolith bundle into focused per-feature chunks', () => {
  const viteCfg = fs.readFileSync('vite.config.ts', 'utf8');
  for (const chunk of ['chunk-admin', 'chunk-api', 'chunk-auth', 'chunk-dashboard', 'chunk-cbt', 'chunk-media', 'chunk-typing', 'chunk-video', 'chunk-books']) {
    assert.ok(viteCfg.includes(`'${chunk}'`), `vite.config.ts must emit ${chunk}`);
  }
  assert.ok(!viteCfg.includes("return 'chunk-app'"), 'Single 4.6MB chunk-app monolith must be split');
});

test('backend/Code.gs implements pure Apps Script scaling safeguards without schema changes', () => {
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /var OTP_EMAIL_RESERVE_QUOTA_ = 35;/);
  assert.match(gas, /criticalReserve:\s*35/);
  assert.match(gas, /function checkGasActionRateLimit_\(/);
  assert.match(gas, /function getArchiveSheetForTab_\(/);
  assert.match(gas, /ARCHIVE_SPREADSHEET_ID/);
  assert.match(gas, /function generateNextBookInvoiceNo_\(/);
  assert.match(gas, /function isBookOrderAddressLockedServer_\(/);
  assert.match(gas, /function runMasterClockDispatcher\(\)/);
  assert.match(gas, /function installMasterClockTrigger\(\)/);
  assert.ok(gas.includes("getSheetData('BOOK_ORDERS') || []") && gas.includes('existingOrderId'), 'Fee submit must cross-check BOOK_ORDERS for duplicate UTR');
  assert.ok(gas.includes("getSheetData('FEE_LEDGER') || []") && gas.includes('existingReceiptNo'), 'Book order submit must cross-check FEE_LEDGER for duplicate UTR');
});
