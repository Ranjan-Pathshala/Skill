import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildIndiaPostManifestCsv,
  parseBookCartItemsJson,
  parseSpeedPostReceiptPaste,
  buildBookBundlePresets,
  buildShippingDelayReminderMessage,
} from './bookShipping.ts';
import {
  buildCbtWrongAnswersPrintSheetHtml,
  diffBackupJsonAgainstLive,
  buildWeeklyStudyPlannerPrintSheetHtml,
  countLowStockPhysicalBooks,
  computeEligibleCartCouponSubtotal,
  isBookRecommendedForBatch,
} from './studentOpsPolish.ts';

test('buildIndiaPostManifestCsv uses per-book WeightGrams and cart ItemsJSON sums', () => {
  const csv = buildIndiaPostManifestCsv(
    [
      {
        orderId: 'BK-1',
        bookId: 'B1',
        bookTitle: 'Shorthand Vol 1',
        formatChosen: 'physical',
        status: 'APPROVED',
        shippingName: 'Asha',
        shippingAddress: '12 Main Road, Patna',
        pincode: '800001',
      },
      {
        orderId: 'BKCRT-2',
        bookId: 'CART',
        bookTitle: 'Cart (2 titles)',
        formatChosen: 'combo',
        status: 'APPROVED',
        shippingName: 'Ravi',
        shippingAddress: '45 Civil Lines, Gaya',
        pincode: '823001',
        itemsJson: JSON.stringify([
          { bookId: 'B1', title: 'Shorthand Vol 1', formatType: 'physical', unitPriceInr: 250, qty: 2 },
          { bookId: 'B2', title: 'Hindi eBook', formatType: 'virtual', unitPriceInr: 99, qty: 1 },
        ]),
      },
    ],
    [{ bookId: 'B1', title: 'Shorthand Vol 1', weightGrams: 520 }],
  );

  assert.match(csv, /"520"/); // single book uses exact 520g
  assert.match(csv, /"1040"/); // cart sums 2 × 520g and excludes virtual eBook weight
});

test('parseBookCartItemsJson handles invalid JSON safely and clamps qty', () => {
  assert.deepEqual(parseBookCartItemsJson('not-json'), []);
  assert.deepEqual(parseBookCartItemsJson('-'), []);
  const parsed = parseBookCartItemsJson(JSON.stringify([
    { bookId: 'B1', title: 'Vol 1', formatType: 'combo', unitPriceInr: 400, qty: 99 },
  ]));
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].qty, 10);
  assert.equal(parsed[0].formatType, 'combo');
});

test('buildCbtWrongAnswersPrintSheetHtml filters correct rows and escapes XSS', () => {
  const html = buildCbtWrongAnswersPrintSheetHtml(
    [
      { question: 'Q OK', isCorrect: true, yourAnswer: 'A', correctAnswer: 'A' },
      { question: 'Capital <script>alert(1)</script>?', section: 'GK', yourAnswer: 'X', correctAnswer: 'Delhi', explanation: 'Capital city' },
    ],
    { title: 'SSC Mock 1', studentName: 'Priya <b>' },
  );
  assert.doesNotMatch(html, /Q OK/);
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /Priya &lt;b&gt;/);
  assert.match(html, /Delhi/);
});

test('diffBackupJsonAgainstLive computes row deltas and flags >20% drop warnings', () => {
  const res = diffBackupJsonAgainstLive(
    JSON.stringify({
      exportedAt: '2026-12-01T00:00:00Z',
      sheets: {
        USERS: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }, { id: 7 }, { id: 8 }, { id: 9 }, { id: 10 }],
        BOOKS: [{ id: 'B1' }, { id: 'B2' }],
      },
    }),
    { USERS: 5, BOOKS: 3 },
  );
  assert.equal(res.ok, true);
  assert.equal(res.totalBackupRows, 12);
  assert.equal(res.warnings.length, 1);
  assert.match(res.warnings[0], /USERS/);
  const booksDiff = res.sheets.find((s) => s.sheetName === 'BOOKS');
  assert.equal(booksDiff?.delta, 1);

  const bad = diffBackupJsonAgainstLive('{bad json');
  assert.equal(bad.ok, false);
});

test('backend/Code.gs exposes WeightGrams, ItemsJSON, rate-limit, submitBookCartOrder, and Owner diag APIs', () => {
  const gs = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gs, /'WeightGrams'/);
  assert.match(gs, /'ItemsJSON'/);
  assert.match(gs, /case 'submitBookCartOrder':/);
  assert.match(gs, /function handleSubmitBookCartOrder\(/);
  assert.match(gs, /rp_pubtrk_fail_/);
  assert.match(gs, /function handleGetBackendDiagErrors\(/);
  assert.match(gs, /function handleClearBackendDiagErrors\(/);
  assert.match(gs, /function getBoundedSheetTailRows_\(/);
  // Invariant: createSpreadsheetBackup must remain excluded from WRITE_ACTIONS
  const writeMatch = gs.match(/var WRITE_ACTIONS\s*=\s*\{[\s\S]*?\};/);
  assert.ok(writeMatch);
  assert.doesNotMatch(writeMatch[0], /'createSpreadsheetBackup'\s*:\s*true/);
});

test('admin.html includes WeightGrams input and Owner diagnostics + dry-run backup card', () => {
  const html = fs.readFileSync('src/templates/views/admin.html', 'utf8');
  assert.match(html, /id="admin-book-weight-grams"/);
  assert.match(html, /id="as-owner-diag-backup-card"/);
  assert.match(html, /id="rp-diag-load-btn"/);
  assert.match(html, /id="rp-diag-clear-btn"/);
  assert.match(html, /id="rp-backup-dryrun-file"/);
});

test('parseSpeedPostReceiptPaste parses India Post receipts and reports invalid lines', () => {
  const res = parseSpeedPostReceiptPaste([
    'Order ID, AWB',
    'BKORD-101  EE123456789IN',
    'BKCRT-202, EB987654321IN',
    'broken-line-no-awb',
  ].join('\n'));
  assert.equal(res.entries.length, 2);
  assert.equal(res.skipped, 1);
  assert.equal(res.entries[0].orderId, 'BKORD-101');
  assert.equal(res.entries[0].courierPartner, 'India Post');
  assert.equal(res.entries[0].trackingNumber, 'EE123456789IN');
  assert.equal(res.entries[1].status, 'SHIPPED');
});

test('buildBookBundlePresets builds all-printed and category presets only for in-stock physical books', () => {
  const presets = buildBookBundlePresets([
    { bookId: 'B1', title: 'Steno 1', category: 'Steno', formatType: 'both', physicalPrice: 200, stockQty: 5, isActive: true },
    { bookId: 'B2', title: 'Steno 2', category: 'Steno', formatType: 'physical', physicalPrice: 250, stockQty: 4, isActive: true },
    { bookId: 'B3', title: 'Typing Guide', category: 'Typing', formatType: 'physical', physicalPrice: 150, stockQty: 3, isActive: true },
    { bookId: 'B4', title: 'eBook Only', category: 'Steno', formatType: 'virtual', physicalPrice: 0, stockQty: 10, isActive: true },
    { bookId: 'B5', title: 'OOS Book', category: 'Steno', formatType: 'physical', physicalPrice: 180, stockQty: 0, isActive: true },
  ]);
  assert.ok(presets.length >= 2);
  assert.equal(presets[0].id, 'all-printed-set');
  assert.equal(presets[0].items.length, 3);
  assert.equal(presets[0].totalInr, 600);
  const stenoPack = presets.find((p) => p.label.startsWith('Steno Pack'));
  assert.ok(stenoPack);
  assert.equal(stenoPack?.items.length, 2);
});

test('buildShippingDelayReminderMessage includes order id, courier, AWB, and tracking URL', () => {
  const msg = buildShippingDelayReminderMessage({
    orderId: 'BKORD-77',
    shippingName: 'Meera',
    bookTitle: 'Shorthand Vol 1',
    courierPartner: 'India Post',
    trackingNumber: 'EE111222333IN',
    status: 'SHIPPED',
  });
  assert.match(msg, /BKORD-77/);
  assert.match(msg, /Meera/);
  assert.match(msg, /EE111222333IN/);
  assert.match(msg, /indiapost\.gov\.in/i);
});

test('buildWeeklyStudyPlannerPrintSheetHtml renders 7 days and escapes XSS', () => {
  const html = buildWeeklyStudyPlannerPrintSheetHtml({
    studentName: 'Kiran <img src=x>',
    examName: 'SSC Steno',
    countdownLabel: '14 days left',
    dailyWpmGoal: 100,
    weakWords: ['parliament', '<b>committee</b>', 'parliament'],
  });
  assert.doesNotMatch(html, /<img src=x>/i);
  assert.match(html, /Kiran &lt;img src=x&gt;/);
  assert.match(html, /14 days left/);
  assert.match(html, /100 WPM/);
  assert.match(html, /Mon/);
  assert.match(html, /Sun/);
  assert.match(html, /&lt;b&gt;committee&lt;\/b&gt;/);
});

test('backend/Code.gs unlocks eBooks from FormatChosen + ItemsJSON, restocks cart items, and applies cart coupons', () => {
  const gs = fs.readFileSync('backend/Code.gs', 'utf8');
  const attachFn = gs.match(/function attachAuthorizedBookPdfUrls_[\s\S]*?\n\}/);
  assert.ok(attachFn);
  assert.match(attachFn[0], /o\.FormatChosen/);
  assert.match(attachFn[0], /o\.ValidUntil/);
  assert.match(attachFn[0], /o\.ItemsJSON/);

  const statusFn = gs.match(/function handleUpdateBookOrderStatus[\s\S]*?\n\}\n\n\/\/ Public zero-PII/);
  assert.ok(statusFn);
  assert.match(statusFn[0], /itemsjson/);
  assert.match(statusFn[0], /shouldDecrement/);
  assert.match(statusFn[0], /stockAdjustedUnits/);

  const cartFn = gs.match(/function handleSubmitBookCartOrder[\s\S]*?\n\}\n\n\/\/ ====/);
  assert.ok(cartFn);
  assert.match(cartFn[0], /evaluateBookCouponServer_/);
  assert.match(cartFn[0], /'CouponCode': appliedCouponCode/);
  assert.match(cartFn[0], /'DiscountAmount': discountAmount/);
  assert.match(cartFn[0], /BOOK_COUPONS/);
  assert.match(cartFn[0], /UsedCount/);
});

test('countLowStockPhysicalBooks counts only active physical/combo books below threshold', () => {
  const res = countLowStockPhysicalBooks([
    { title: 'Print A', formatType: 'physical', stockQty: 3, isActive: true },
    { title: 'Combo B', formatType: 'both', stockQty: 9, isActive: true },
    { title: 'Healthy C', formatType: 'physical', stockQty: 25, isActive: true },
    { title: 'eBook D', formatType: 'virtual', stockQty: 0, isActive: true },
    { title: 'Inactive E', formatType: 'physical', stockQty: 1, isActive: false },
  ], 10);
  assert.equal(res.count, 2);
  assert.deepEqual(res.titles, ['Print A', 'Combo B']);
});

test('computeEligibleCartCouponSubtotal enforces formatScope and targetBookIds strictly', () => {
  const mixedCart = [
    { bookId: 'B1', formatType: 'physical', unitPriceInr: 300, qty: 1 },
    { bookId: 'B2', formatType: 'virtual', unitPriceInr: 120, qty: 1 },
    { bookId: 'B3', formatType: 'combo', unitPriceInr: 400, qty: 1 },
  ];
  const physOnly = computeEligibleCartCouponSubtotal(mixedCart, { formatScope: 'PHYSICAL' });
  assert.equal(physOnly.eligibleSubtotal, 700); // B1 + B3 only, excludes B2 virtual
  assert.equal(physOnly.matchedCount, 2);

  const virtSpecific = computeEligibleCartCouponSubtotal(mixedCart, {
    appliesTo: 'SPECIFIC',
    targetBookIds: ['B2'],
    formatScope: 'VIRTUAL',
  });
  assert.equal(virtSpecific.eligibleSubtotal, 120);
  assert.equal(virtSpecific.matchedBookId, 'B2');

  const noMatch = computeEligibleCartCouponSubtotal(
    [{ bookId: 'B2', formatType: 'virtual', unitPriceInr: 120, qty: 1 }],
    { formatScope: 'PHYSICAL' },
  );
  assert.equal(noMatch.matchedCount, 0);
  assert.equal(noMatch.eligibleSubtotal, 0);
});

test('isBookRecommendedForBatch matches explicit batch tags and domain keywords safely', () => {
  assert.equal(isBookRecommendedForBatch({ recommendedBatch: 'SSC-Steno-2026', title: 'General' }, 'SSC-Steno-2026'), true);
  assert.equal(isBookRecommendedForBatch({ recommendedBatch: 'High Court', title: 'General' }, 'SSC-Steno-2026'), false);
  assert.equal(isBookRecommendedForBatch({ category: 'Hindi Typing', title: 'Remington Guide' }, 'Hindi-Typing-Batch'), true);
  assert.equal(isBookRecommendedForBatch({ category: 'Steno', title: 'Pitman Vol 1' }, 'RP-Trial'), false);
});

test('backend/Code.gs wires cancelMyPendingBookOrder safely and guards combo cart coupons by formatScope', () => {
  const gs = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gs, /'cancelMyPendingBookOrder':\s*true/);
  assert.match(gs, /case 'cancelMyPendingBookOrder':/);
  const cancelFn = gs.match(/function handleCancelMyPendingBookOrder[\s\S]*?\n\}\n\n\/\/ ====/);
  assert.ok(cancelFn);
  assert.match(cancelFn[0], /_verifiedUserId/);
  assert.match(cancelFn[0], /curStatus !== 'PENDING'/);
  assert.match(cancelFn[0], /'Status': 'CANCELLED'/);

  const cartFn = gs.match(/function handleSubmitBookCartOrder[\s\S]*?\n\}\n\n\/\/ Student self-service/);
  assert.ok(cartFn);
  assert.match(cartFn[0], /cFmtScope === 'PHYSICAL'/);
  assert.match(cartFn[0], /cFmtScope === 'VIRTUAL'/);
  assert.match(cartFn[0], /matchedItemCount === 0/);
  assert.match(cartFn[0], /Math\.min\(eligibleBase,/);
});


