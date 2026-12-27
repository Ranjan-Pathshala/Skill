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
  assert.match(gas, /var BACKEND_SCHEMA_VERSION = '2026\.12\.26-schema-clean-v4';/);
  assert.match(gas, /'RefundNote', 'InvoiceNo'/);
  assert.match(gas, /function findSheetRowByExactKey_\(/);
  assert.match(gas, /function readSheetTailMatrix_\(/);
  assert.match(gas, /function getCachedRowCountFast_\(/);
  assert.match(gas, /function pruneOldResolvedShorthandPadMedia_\(/);
  assert.match(gas, /existing\.getLastRow\(\) >= 40000/);
  assert.match(gas, /var activeOnly = payload\.activeOnly !== false;/);
});

test('packing slip and dispatch CSV include persisted InvoiceNo when present', async () => {
  const { buildCourierPackingSlipHtml } = await import('./bookShipping');
  const html = buildCourierPackingSlipHtml({
    OrderID: 'BK-99',
    InvoiceNo: 'RP-2026-0042',
    BookTitle: 'Dictation Master',
    UserName: 'Rohan',
    AmountPaid: 400,
  });
  assert.ok(html.includes('RP-2026-0042'), 'Packing slip must display persisted InvoiceNo');
  const csv = buildMonthlyBookDispatchReportCsv([
    {
      OrderID: 'BK-99',
      InvoiceNo: 'RP-2026-0042',
      CreatedAt: '2026-12-26T10:00:00Z',
      UserName: 'Rohan',
      BookTitle: 'Dictation Master',
      FormatChosen: 'physical',
      AmountPaid: 400,
      Status: 'SHIPPED',
    },
  ], '2026-12');
  assert.ok(csv.includes('"InvoiceNo"'));
  assert.ok(csv.includes('"RP-2026-0042"'));
});

test('findSheetRowByExactKey_, readSheetTailMatrix_, and pruneOldResolvedShorthandPadMedia_ execute cleanly', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function findSheetRowByExactKey_(');
  const helpersCode = gas.slice(start);

  const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
  const recentDate = new Date(Date.now() - 5 * 86400000).toISOString();
  const padRows: unknown[][] = [
    ['PadID', 'ReviewStatus', 'ImageDataOrUrl', 'ReviewedAt', 'SubmittedAt'],
    ['P-1', 'PENDING', 'https://drive.google.com/file/d/12345678901234567890/view', '', oldDate],
    ['P-2', 'APPROVED', 'https://drive.google.com/file/d/abcdefghijklmnopqrst/view', oldDate, oldDate],
    ['P-3', 'APPROVED', 'https://drive.google.com/file/d/zzzzzzzzzzzzzzzzzzzz/view', recentDate, recentDate],
  ];
  const trashedIds: string[] = [];
  const writtenCells: Array<{ r: number; c: number; v: unknown }> = [];
  const mockPadSheet = {
    getLastRow: () => padRows.length,
    getLastColumn: () => padRows[0].length,
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => padRows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
      setValue: (v: unknown) => {
        padRows[row - 1][col - 1] = v;
        writtenCells.push({ r: row, c: col, v });
      },
    }),
  };

  const sandbox = {
    DbConnectionManager: { getSheet: () => mockPadSheet },
    CacheService: { getScriptCache: () => null },
    DriveApp: { getFileById: (id: string) => ({ setTrashed: (t: boolean) => { if (t) trashedIds.push(id); } }) },
    invalidateSheetCache: () => {},
  };
  vm.runInNewContext(helpersCode, sandbox);
  const ctx = sandbox as unknown as {
    findSheetRowByExactKey_: (s: typeof mockPadSheet, c: number, v: string) => number;
    readSheetTailMatrix_: (s: typeof mockPadSheet, n: number) => unknown[][];
    pruneOldResolvedShorthandPadMedia_: (d: number) => number;
  };

  assert.equal(ctx.findSheetRowByExactKey_(mockPadSheet, 1, 'P-2'), 3);
  assert.equal(ctx.findSheetRowByExactKey_(mockPadSheet, 1, 'MISSING'), -1);
  const tail = ctx.readSheetTailMatrix_(mockPadSheet, 2);
  assert.equal(tail.length, 3);
  assert.equal(tail[0][0], 'PadID');
  assert.equal(tail[1][0], 'P-2');
  assert.equal(tail[2][0], 'P-3');

  const cleaned = ctx.pruneOldResolvedShorthandPadMedia_(90);
  assert.equal(cleaned, 1);
  assert.deepEqual(trashedIds, ['abcdefghijklmnopqrst']);
  assert.equal(padRows[1][2], 'https://drive.google.com/file/d/12345678901234567890/view', 'PENDING upload must never be deleted');
  assert.equal(padRows[2][2], '[Cleaned after 90d]');
  assert.equal(padRows[3][2], 'https://drive.google.com/file/d/zzzzzzzzzzzzzzzzzzzz/view', 'Recent approved upload must remain');
});

test('pruneOldResolvedShorthandPadMedia_ ignores non-Google URLs matching /d/ or ?id=', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function pruneOldResolvedShorthandPadMedia_(');
  const fnCode = gas.slice(start);

  const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
  const padRows: unknown[][] = [
    ['PadID', 'ReviewStatus', 'ImageDataOrUrl', 'ReviewedAt', 'SubmittedAt'],
    ['P-EXT', 'APPROVED', 'https://cdn.example.com/item?id=12345678901234567890', oldDate, oldDate],
    ['P-DOCS', 'REVIEWED', 'https://docs.google.com/uc?id=abcdefghijklmnopqrst', oldDate, oldDate],
  ];
  const trashedIds: string[] = [];
  const mockSheet = {
    getLastRow: () => padRows.length,
    getLastColumn: () => padRows[0].length,
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => padRows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
      setValue: (v: unknown) => {
        padRows[row - 1][col - 1] = v;
      },
    }),
  };
  const sandbox = {
    DbConnectionManager: { getSheet: () => mockSheet },
    DriveApp: { getFileById: (id: string) => ({ setTrashed: (t: boolean) => { if (t) trashedIds.push(id); } }) },
    invalidateSheetCache: () => {},
  };
  vm.runInNewContext(fnCode, sandbox);
  const ctx = sandbox as unknown as { pruneOldResolvedShorthandPadMedia_: (d: number) => number };
  assert.equal(ctx.pruneOldResolvedShorthandPadMedia_(90), 2);
  assert.deepEqual(trashedIds, ['abcdefghijklmnopqrst']);
});

test('generateNextBookInvoiceNo_ increments atomically via PropertiesService even when SETTINGS cache is stale', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function generateNextBookInvoiceNo_(');
  const end = gas.indexOf('function runMasterClockDispatcher(');
  const fnCode = gas.slice(start, end);

  const year = String(new Date().getFullYear());
  const propStore: Record<string, string> = {};
  const settingsMirrors: Array<Record<string, string>> = [];
  const sandbox = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propStore[k] ?? null,
        setProperty: (k: string, v: string) => { propStore[k] = v; },
      }),
    },
    getSheetData: () => [{ Key: 'BOOK_INVOICE_COUNTER_' + year, Value: '5' }],
    upsertSettingsScalarMap: (m: Record<string, string>) => { settingsMirrors.push(m); },
  };
  vm.runInNewContext(fnCode, sandbox);
  const ctx = sandbox as unknown as { generateNextBookInvoiceNo_: () => string };
  assert.equal(ctx.generateNextBookInvoiceNo_(), `RP-${year}-0006`);
  assert.equal(ctx.generateNextBookInvoiceNo_(), `RP-${year}-0007`);
  assert.equal(propStore['BOOK_INVOICE_COUNTER_' + year], '7');
  assert.equal(settingsMirrors.length, 2);
});

test('periodic report emails sanitize portalUrl and return skippedInactive; caching and dead-code cleanup are intact', () => {
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /var safePortalUrl = \/\^https\?:\\\/\\\/\/i\.test\(rawPortalUrl\)/);
  assert.match(gas, /skippedInactive: skippedInactive,/);
  assert.match(gas, /skipped inactive: ' \+ skippedInactive/);
  assert.match(gas, /RP_FEE_CONFIG_V1_/);
  assert.match(gas, /RP_BOOK_COUPONS_PUB_V1_/);

  const bootTheme = fs.readFileSync('public/boot-theme.js', 'utf8');
  assert.match(bootTheme, /if \(deferredLink\.sheet\)/);
  assert.match(bootTheme, /setTimeout\(activateDeferredLinks, 1000\)/);

  const apiCore = fs.readFileSync('src/features/apiAndCore.js', 'utf8');
  assert.ok(!apiCore.includes('getStudentWishlist'), 'Dead getStudentWishlist action must be removed from apiAndCore.js');
  assert.match(apiCore, /SHORT_READ_CACHE_TTL_MS = 120000;/);
  assert.match(apiCore, /getBookCoupons: true,/);
  assert.match(apiCore, /getSheetHealthStats: true,/);
  assert.match(apiCore, /getPeriodicEmailSettings: true,/);
  assert.match(apiCore, /getShiftHandoverNotes: true,/);

  const serverTs = fs.readFileSync('server.ts', 'utf8');
  assert.ok(!serverTs.includes('getStudentWishlist'), 'Dead getStudentWishlist entry must be removed from server.ts');

  const cbtHtml = fs.readFileSync('src/templates/views/cbttest.html', 'utf8');
  assert.match(cbtHtml, /rp-cbt-ssc-emblem" decoding="async"/);
});

