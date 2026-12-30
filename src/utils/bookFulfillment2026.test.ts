import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildUpiPaymentUri,
  estimateDispatchEtaByPincode,
  computeBookStockStatus,
  detectBookOrderRiskFlags,
  buildHalfPageInvoiceDispatchSheetHtml,
  buildIndiaPostManifestCsv,
  findStaleBookOrders,
  estimateBookReorderInsights,
  computeMultiBookCartSummary,
  buildWeakWordsPrintSheetHtml,
} from './bookShipping.ts';

test('buildUpiPaymentUri constructs valid deep links and rejects bad inputs', () => {
  const uri = buildUpiPaymentUri({
    upiId: 'ranjanpathshala@okaxis',
    payeeName: 'Ranjan Pathshala',
    amountInr: 349.5,
    note: 'Book Order RP-101',
    orderId: 'ORD-101',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  const params = new URLSearchParams(uri.replace('upi://pay?', ''));
  assert.equal(params.get('pa'), 'ranjanpathshala@okaxis');
  assert.equal(params.get('am'), '349.50');
  assert.equal(params.get('cu'), 'INR');
  assert.equal(params.get('tr'), 'ORD-101');

  assert.equal(buildUpiPaymentUri({ upiId: 'invalid-upi', amountInr: 100 }), '');
  assert.equal(buildUpiPaymentUri({ upiId: 'a@b', amountInr: 0 }), '');
  assert.equal(buildUpiPaymentUri({ upiId: 'a@okaxis', amountInr: -50 }), '');
});

test('estimateDispatchEtaByPincode returns zone-aware delivery estimates', () => {
  const bihar = estimateDispatchEtaByPincode('800001');
  assert.equal(bihar.valid, true);
  assert.equal(bihar.minDays, 2);
  assert.equal(bihar.maxDays, 4);

  const remote = estimateDispatchEtaByPincode('799001');
  assert.equal(remote.valid, true);
  assert.equal(remote.maxDays, 8);

  const metro = estimateDispatchEtaByPincode('110001');
  assert.equal(metro.valid, true);
  assert.equal(metro.minDays, 3);

  const invalid = estimateDispatchEtaByPincode('012345');
  assert.equal(invalid.valid, false);
});

test('computeBookStockStatus classifies out_of_stock, low_stock, and in_stock', () => {
  const oos = computeBookStockStatus(0);
  assert.equal(oos.level, 'out_of_stock');
  assert.match(oos.badgeText, /eBook Still Available/i);

  const low = computeBookStockStatus(3);
  assert.equal(low.level, 'low_stock');
  assert.match(low.badgeText, /3 left/);

  const ok = computeBookStockStatus(25);
  assert.equal(ok.level, 'in_stock');
  assert.equal(ok.qty, 25);
});

test('detectBookOrderRiskFlags flags repeat RTO, duplicate addresses, short addresses, and bad PINs', () => {
  const orders = [
    {
      orderId: 'O-RTO',
      userEmail: 'rto@example.com',
      shippingPhone: '9876543210',
      formatChosen: 'physical',
      status: 'RTO',
      shippingAddress: 'Village Rampur Near Station Road Patna',
      pincode: '800001',
    },
    {
      orderId: 'O-NEW',
      userEmail: 'rto@example.com',
      shippingPhone: '9876543210',
      formatChosen: 'physical',
      status: 'APPROVED',
      shippingAddress: 'Near Bus',
      pincode: '01234',
    },
    {
      orderId: 'O-DUP1',
      userEmail: 'user1@example.com',
      shippingPhone: '9111111111',
      formatChosen: 'combo',
      status: 'APPROVED',
      shippingAddress: 'House 42 Gandhi Nagar Main Road Patna',
      pincode: '800002',
    },
    {
      orderId: 'O-DUP2',
      userEmail: 'user2@example.com',
      shippingPhone: '9222222222',
      formatChosen: 'physical',
      status: 'PENDING',
      shippingAddress: 'House 42 Gandhi Nagar Main Road Patna',
      pincode: '800002',
    },
    {
      orderId: 'O-DIG',
      userEmail: 'digital@example.com',
      formatChosen: 'virtual',
      status: 'APPROVED',
    },
  ];
  const flags = detectBookOrderRiskFlags(orders);
  assert.ok(flags['O-NEW'].codes.includes('REPEAT_RTO'));
  assert.ok(flags['O-NEW'].codes.includes('SHORT_ADDRESS'));
  assert.ok(flags['O-NEW'].codes.includes('INVALID_PIN'));
  assert.ok(flags['O-DUP1'].codes.includes('DUPLICATE_ADDRESS'));
  assert.ok(flags['O-DUP2'].codes.includes('DUPLICATE_ADDRESS'));
  assert.equal(flags['O-DIG'], undefined);
});

test('buildHalfPageInvoiceDispatchSheetHtml groups 2 orders per pair and escapes untrusted HTML', () => {
  const html = buildHalfPageInvoiceDispatchSheetHtml([
    {
      orderId: 'ORD-1',
      invoiceNumber: 'RPS-B-001',
      userName: '<script>alert(1)</script>Rahul',
      shippingPhone: '9876543210',
      shippingAddress: '12 <img src=x onerror=alert(2)> MG Road',
      pincode: '800001',
      bookTitle: 'SSC Steno Guide',
      formatChosen: 'physical',
      amountPaid: 399,
      paymentRef: 'UTR123456',
    },
    {
      orderId: 'ORD-2',
      userName: 'Priya',
      shippingAddress: 'Flat 4B Boring Road Patna',
      pincode: '800013',
      bookTitle: 'High Court Combo',
      formatChosen: 'combo',
      amountPaid: 549,
    },
    {
      orderId: 'ORD-3',
      userName: 'Amit',
      shippingAddress: 'Station Chowk Gaya',
      pincode: '823001',
      bookTitle: 'Shorthand Speedbook',
      formatChosen: 'physical',
      amountPaid: 299,
    },
  ]);
  assert.equal((html.match(/class="rp-halfpage-pair"/g) || []).length, 2);
  assert.equal((html.match(/class="rp-halfpage-card"/g) || []).length, 3);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;script&gt;'));
});

test('backend/Code.gs keeps slow Drive createSpreadsheetBackup lock-free and includes free emailQueueDrain & Drive JSON backup triggers', () => {
  const code = fs.readFileSync('backend/Code.gs', 'utf8');
  const writeMatch = code.match(/var WRITE_ACTIONS = \{([\s\S]*?)\};/);
  assert.ok(writeMatch, 'WRITE_ACTIONS map missing');
  assert.ok(!writeMatch[1].includes("'createSpreadsheetBackup': true"));
  assert.ok(code.includes('function runScheduledEmailQueueDrainTrigger()'));
  assert.ok(code.includes('function setupEmailQueueDrainTrigger()'));
  assert.ok(code.includes('function runMonthlyDriveJsonBackupTrigger()'));
  assert.ok(code.includes('function setupMonthlyDriveJsonBackupTrigger()'));
  assert.ok(code.includes("emailQueueDrain: 'runScheduledEmailQueueDrainTrigger'"));
});

test('GitHub Actions CI workflow and backend/MODULES.md exist with required checks', () => {
  const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.ok(ci.includes('npm run check:safety'));
  assert.ok(ci.includes('npm run lint:strict'));
  assert.ok(ci.includes('npm test'));
  assert.ok(ci.includes('verify-deploy-readiness.mjs'));
  assert.ok(fs.existsSync('backend/MODULES.md'));
});

test('buildIndiaPostManifestCsv includes ready parcels only and neutralizes CSV formula injection', () => {
  const csv = buildIndiaPostManifestCsv([
    {
      orderId: 'ORD-1',
      invoiceNumber: 'INV-1',
      userName: '=CMD|calc',
      shippingAddress: '12 Main Rd',
      city: 'Patna',
      pincode: '800001',
      shippingPhone: '9876543210',
      bookTitle: 'SSC Book',
      formatChosen: 'physical',
      status: 'APPROVED',
    },
    {
      orderId: 'ORD-2',
      userName: 'Shipped User',
      formatChosen: 'physical',
      status: 'SHIPPED',
    },
    {
      orderId: 'ORD-3',
      userName: 'Digital User',
      formatChosen: 'virtual',
      status: 'APPROVED',
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('EstWeightGrams'));
  assert.ok(lines[1].includes("'=CMD|calc"));
});

test('findStaleBookOrders detects unpacked >48h and in-transit >7d physical orders', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const summary = findStaleBookOrders(
    [
      { orderId: 'S-1', formatChosen: 'physical', status: 'APPROVED', createdAt: '2026-12-27T00:00:00Z' },
      { orderId: 'S-2', formatChosen: 'combo', status: 'SHIPPED', createdAt: '2026-12-20T00:00:00Z' },
      { orderId: 'S-3', formatChosen: 'physical', status: 'APPROVED', createdAt: '2026-12-30T00:00:00Z' },
      { orderId: 'S-4', formatChosen: 'virtual', status: 'APPROVED', createdAt: '2026-12-01T00:00:00Z' },
    ],
    now,
  );
  assert.equal(summary.unpackedOver48h.length, 1);
  assert.equal(summary.inTransitOver7d.length, 1);
  assert.equal(summary.totalStaleCount, 2);
});

test('estimateBookReorderInsights computes daily velocity and URGENT/SOON/OK flags', () => {
  const now = Date.parse('2026-12-30T12:00:00Z');
  const books = [
    { bookId: 'B1', title: 'Steno Guide', stockQty: 2, formatType: 'both' },
    { bookId: 'B2', title: 'Digital Only', stockQty: 0, formatType: 'virtual' },
    { bookId: 'B3', title: 'Typing Book', stockQty: 40, formatType: 'physical' },
  ];
  const orders = Array.from({ length: 15 }, (_, i) => ({
    orderId: `O-${i}`,
    bookId: 'B1',
    formatChosen: 'physical',
    status: 'DELIVERED',
    createdAt: '2026-12-15T10:00:00Z',
  }));
  const insights = estimateBookReorderInsights(books, orders, 30, now);
  assert.equal(insights.length, 2);
  const b1 = insights.find((x) => x.bookId === 'B1')!;
  assert.equal(b1.status, 'URGENT');
  assert.equal(b1.daysLeft, 4);
  const b3 = insights.find((x) => x.bookId === 'B3')!;
  assert.equal(b3.status, 'OK');
});

test('computeMultiBookCartSummary bundles physical items into one parcel and calculates savings', () => {
  const cart = computeMultiBookCartSummary(
    [
      { bookId: 'B1', title: 'Book One', formatType: 'physical', unitPriceInr: 200, qty: 1 },
      { bookId: 'B2', title: 'Book Two', formatType: 'combo', unitPriceInr: 250, qty: 1 },
    ],
    { freeDeliveryThresholdInr: 499, standardShippingFeeInr: 50 },
  );
  assert.equal(cart.itemCount, 2);
  assert.equal(cart.physicalParcelCount, 2);
  assert.equal(cart.subtotalInr, 450);
  assert.equal(cart.shippingFeeInr, 50);
  assert.equal(cart.totalPayableInr, 500);
  assert.match(cart.combinedSavingsHint, /saves ~₹50/i);
});

test('buildWeakWordsPrintSheetHtml deduplicates words and escapes untrusted HTML', () => {
  const html = buildWeakWordsPrintSheetHtml(['parliament', '<b>court</b>', 'parliament'], '<script>x</script>Ravi');
  assert.equal((html.match(/class="rp-ww-print-row"/g) || []).length, 2);
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<b>court</b>'));
  assert.ok(html.includes('&lt;b&gt;court&lt;/b&gt;'));
});

test('backend/Code.gs and admin UI include auto-restock, auto-prune, diag ring-buffer, public tracking lookup, and emailQueueDrain card', () => {
  const code = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.ok(code.includes('function recordBackendDiagError_('));
  assert.ok(code.includes('function pruneOldSentEmailQueueRows_('));
  assert.ok(code.includes('function handleLookupBookOrderTrackingPublic('));
  assert.ok(code.includes("case 'lookupBookOrderTrackingPublic':"));
  assert.ok(code.includes('holdingStatuses[prevStatusUp] && releaseStatuses[nextStatus]'));
  assert.ok(code.includes('allFiles.length; fi++'));

  const adminHtml = fs.readFileSync('src/templates/views/admin.html', 'utf8');
  assert.ok(adminHtml.includes('id="auto-freq-emailQueueDrain"'));
  assert.ok(adminHtml.includes('id="auto-status-emailQueueDrain"'));
});

