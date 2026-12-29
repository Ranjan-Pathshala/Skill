import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseBlockedPinPrefixes,
  checkPincodeServiceability,
  computeRtoSummary,
  formatSequentialInvoiceNo,
  buildA4DispatchLabelsHtml,
  formatBookmarkTime,
  upsertAudioBookmark,
  evaluateCustomPassageTyping,
  translatePracticeLabel,
  computeExamCountdown,
  computeStreakRecoveryNote,
  resolveEffectiveTheme,
  checkUploadMaterialUrl,
  isOwnAccountAuditRow,
  filterRowsBeforeYear,
  rowsToCsvString,
  extractWeakWordsForQuickDrill,
  resolveLatestPracticeYmd,
} from './completeOpsPack';

test('pincode serviceability and RTO summary compute accurately', () => {
  const blocked = parseBlockedPinPrefixes('799, 1900; 797');
  assert.equal(checkPincodeServiceability('800001', blocked).serviceable, true);
  assert.equal(checkPincodeServiceability('799001', blocked).serviceable, false);
  assert.equal(checkPincodeServiceability('012345', blocked).serviceable, false);

  const summary = computeRtoSummary([
    { status: 'PENDING' },
    { status: 'SHIPPED' },
    { status: 'DELIVERED' },
    { status: 'RTO' },
    { status: 'RETURNED' },
  ]);
  assert.deepEqual(summary, { rtoCount: 2, pendingCount: 1, shippedCount: 1, deliveredCount: 1 });
});

test('sequential invoice numbers and XSS-safe A4 labels generate cleanly', () => {
  assert.equal(formatSequentialInvoiceNo('RPS-B', 7, 2026), 'RPS-B-2026-0007');
  const html = buildA4DispatchLabelsHtml([
    {
      orderId: 'BK-1',
      name: '<script>x</script>Asha',
      phone: '9876543210',
      address: 'Boring Road',
      city: 'Patna',
      pincode: '800001',
      bookTitle: 'Pitman Vol 1',
      format: 'physical',
      invoiceNo: 'RPS-2026-0001',
    },
  ]);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('PREPAID · NON-COD'));
});

test('audio bookmarks and custom passage typing evaluate accurately', () => {
  assert.equal(formatBookmarkTime(84), '01:24');
  let list = upsertAudioBookmark([], 120, 'Conclusion');
  list = upsertAudioBookmark(list, 35, 'Hard para');
  assert.deepEqual(list.map((b) => b.seconds), [35, 120]);

  const evalRes = evaluateCustomPassageTyping('the quick brown fox', 'the quick red fox', 60);
  assert.equal(evalRes.correctWords, 3);
  assert.equal(evalRes.accuracy, 75);
  assert.equal(evalRes.wpm, 4);
});

test('bilingual labels, exam countdown, streak recovery, and auto-theme work cleanly', () => {
  assert.equal(translatePracticeLabel('start_practice', 'hi'), 'अभ्यास शुरू करें');
  assert.equal(translatePracticeLabel('start_practice', 'en'), 'Start Practicing');
  assert.equal(computeExamCountdown('2027-01-08', '2026-12-29').daysLeft, 10);
  assert.equal(computeStreakRecoveryNote('2026-12-27', '2026-12-29').needsRecovery, true);
  assert.equal(computeStreakRecoveryNote('2026-12-28', '2026-12-29').needsRecovery, false);
  assert.equal(resolveEffectiveTheme('auto', true), 'dark');
  assert.equal(resolveEffectiveTheme('auto', false), 'light');
  assert.equal(resolveEffectiveTheme('light', true), 'light');
});

test('upload link duplicate detector, own-account audit highlighter, and archive CSV work accurately', () => {
  assert.equal(checkUploadMaterialUrl('javascript:alert(1)', []).status, 'invalid');
  assert.equal(
    checkUploadMaterialUrl('https://youtu.be/abc123/', [{ title: 'Set 1', url: 'https://youtu.be/abc123' }]).status,
    'duplicate'
  );
  assert.equal(checkUploadMaterialUrl('https://youtu.be/new999', [{ title: 'Set 1', url: 'https://youtu.be/abc123' }]).status, 'ok');

  assert.equal(isOwnAccountAuditRow({ UserID: 'ADM1', TargetUserID: 'adm1' }), true);
  assert.equal(isOwnAccountAuditRow({ UserID: 'ADM1', TargetUserID: 'STU2' }), false);

  const old = filterRowsBeforeYear(
    [{ id: 1, Timestamp: '2025-10-01T00:00:00Z' }, { id: 2, Timestamp: '2026-03-01T00:00:00Z' }],
    2026
  );
  assert.equal(old.length, 1);
  assert.ok(rowsToCsvString(old).includes('2025-10-01'));
});

test('ContentOrUrl duplicate check, weak-word extractor, and latest practice date resolver work cleanly', () => {
  assert.equal(
    checkUploadMaterialUrl('https://youtu.be/xyz999/', [{ Title: 'Lesson 9', ContentOrUrl: 'https://youtu.be/xyz999' }]).status,
    'duplicate'
  );

  const words = extractWeakWordsForQuickDrill(
    [{ word: 'parliament', mastered: false, mistakeCount: 3 }, { word: 'easy', mastered: true, mistakeCount: 1 }],
    [{ repeatedMistakeWordsList: [{ word: 'jurisdiction' }], wrongWords: 'subpoena adjourn' }],
    5
  );
  assert.equal(words[0], 'parliament');
  assert.ok(words.includes('jurisdiction'));
  assert.ok(words.includes('subpoena'));

  const latest = resolveLatestPracticeYmd(
    { LastActive: '2026-12-20' },
    [{ Date: '2026-12-24' }, { Timestamp: '2026-12-28T10:15:00Z' }]
  );
  assert.equal(latest, '2026-12-28');
});

