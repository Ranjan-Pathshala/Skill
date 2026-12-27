import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reconcileScorecardErrors,
  formatCleanSubmissionTimestamp,
  normalizeUniversalSourceUrl,
  sanitizeTelegramHtmlMessage,
  computeComboBundleDiscount,
  computeGstInvoiceBreakdown,
  computeBatchAndAllIndiaPercentile,
  computeCbtSectionTimeAnalytics,
  computeCouponUsageAnalytics,
  findLowStockBooks,
  formatTypingPassageOptionLabel,
  parseDurationToSeconds,
  formatDurationClock,
  computeLeaderboardDualSpeeds,
} from './enterpriseHelpers';

test('reconcileScorecardErrors reconciles full + half*0.5 and never contradicts breakdown', () => {
  const res = reconcileScorecardErrors({
    fullMistakes: 129,
    halfMistakes: 38,
    totalErrors: 127, // stale wrong total reported in bug
  });
  assert.equal(res.fullMistakes, 129);
  assert.equal(res.halfMistakes, 38);
  assert.equal(res.totalWeightedMistakes, 148);
  assert.equal(res.displayLabel, '148 (F:129 / H:38)');

  const oddHalf = reconcileScorecardErrors({ fullMistakes: 4, halfMistakes: 3 });
  assert.equal(oddHalf.totalWeightedMistakes, 5.5);
  assert.equal(oddHalf.displayLabel, '5.5 (F:4 / H:3)');

  const fallback = reconcileScorecardErrors({ fullMistakes: 0, halfMistakes: 0, totalWeightedMistakes: 6.5 });
  assert.equal(fallback.totalWeightedMistakes, 6.5);
});

test('formatCleanSubmissionTimestamp strips GMT+0530 (India Standard Time) and formats cleanly', () => {
  const raw = 'Thu Dec 10 2026 14:22:00 GMT+0530 (India Standard Time)';
  const out = formatCleanSubmissionTimestamp(raw);
  assert.ok(!out.includes('GMT'), `Expected no GMT suffix, got: ${out}`);
  assert.ok(!out.includes('India Standard Time'), `Expected no timezone name, got: ${out}`);
  assert.match(out, /^\d{2}\s[A-Z][a-z]{2}\s\d{4},\s\d{2}:\d{2}\s(?:AM|PM)$/);

  assert.equal(formatCleanSubmissionTimestamp(''), '-');
  assert.equal(formatCleanSubmissionTimestamp(null), '-');
  assert.equal(formatCleanSubmissionTimestamp('10 Dec 2026 GMT+0530 (India Standard Time)'), '10 Dec 2026, 12:00 AM');
});

test('normalizeUniversalSourceUrl normalizes Google Drive, GitHub, YouTube, and Govt URLs', () => {
  const drive = normalizeUniversalSourceUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing', 'pdf');
  assert.equal(drive.provider, 'drive');
  assert.equal(drive.driveFileId, '1AbCdEfGhIjKlMnOpQrStUv');
  assert.equal(drive.normalizedUrl, 'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUv&export=download&confirm=t');

  const gh = normalizeUniversalSourceUrl('https://github.com/ranjanpathshala/notes/blob/main/steno-100wpm.pdf', 'pdf');
  assert.equal(gh.provider, 'github');
  assert.equal(gh.normalizedUrl, 'https://raw.githubusercontent.com/ranjanpathshala/notes/main/steno-100wpm.pdf');

  const yt = normalizeUniversalSourceUrl('https://youtu.be/dQw4w9WgXcQ?t=42', 'video');
  assert.equal(yt.provider, 'youtube');
  assert.equal(yt.youtubeId, 'dQw4w9WgXcQ');
  assert.equal(yt.normalizedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1');

  const ytShorts = normalizeUniversalSourceUrl('https://www.youtube.com/shorts/abcdefghijk', 'video');
  assert.equal(ytShorts.provider, 'youtube');
  assert.equal(ytShorts.youtubeId, 'abcdefghijk');

  const govt = normalizeUniversalSourceUrl('https://ssc.gov.in/api/attachment/uploads/steno_notice.pdf', 'pdf');
  assert.equal(govt.provider, 'govt');
  assert.equal(govt.normalizedUrl, 'https://ssc.gov.in/api/attachment/uploads/steno_notice.pdf');

  const fbWatch = normalizeUniversalSourceUrl('https://www.facebook.com/watch/?v=123456789012345', 'video');
  assert.equal(fbWatch.provider, 'facebook');
  assert.ok(fbWatch.normalizedUrl.startsWith('https://www.facebook.com/plugins/video.php?href='));

  const fbShort = normalizeUniversalSourceUrl('https://fb.watch/abc123XYZ/', 'video');
  assert.equal(fbShort.provider, 'facebook');
  assert.ok(fbShort.normalizedUrl.includes('plugins/video.php'));

  const vimeo = normalizeUniversalSourceUrl('https://vimeo.com/987654321', 'video');
  assert.equal(vimeo.provider, 'vimeo');
  assert.equal(vimeo.vimeoId, '987654321');
  assert.equal(vimeo.normalizedUrl, 'https://player.vimeo.com/video/987654321');

  const dropbox = normalizeUniversalSourceUrl('https://www.dropbox.com/scl/fi/abcdef/dictation.pdf?rlkey=xyz&dl=0', 'pdf');
  assert.equal(dropbox.provider, 'direct');
  assert.ok(dropbox.normalizedUrl.includes('raw=1'));
  assert.ok(!dropbox.normalizedUrl.includes('dl=0'));
});

test('sanitizeTelegramHtmlMessage removes &nbsp; artifacts cleanly', () => {
  const dirty = 'Submission: 4 &nbsp;|&nbsp; Topper: 98.4%&nbsp;&nbsp;Rank 1';
  const clean = sanitizeTelegramHtmlMessage(dirty);
  assert.ok(!clean.includes('&nbsp;'));
  assert.equal(clean, 'Submission: 4 | Topper: 98.4% Rank 1');
});

test('computeComboBundleDiscount computes 0%, 15% duo, and 20% mega combo discounts', () => {
  const single = computeComboBundleDiscount({
    physicalPrice: 400,
    virtualPrice: 200,
    includePhysical: true,
    includeVirtual: false,
  });
  assert.equal(single.tier, 'none');
  assert.equal(single.discountPercent, 0);
  assert.equal(single.finalAmount, 400);

  const duo = computeComboBundleDiscount({
    physicalPrice: 400,
    virtualPrice: 200,
    includePhysical: true,
    includeVirtual: true,
  });
  assert.equal(duo.tier, 'book_duo');
  assert.equal(duo.discountPercent, 15);
  assert.equal(duo.subtotal, 600);
  assert.equal(duo.discountAmount, 90);
  assert.equal(duo.finalAmount, 510);

  const mega = computeComboBundleDiscount({
    physicalPrice: 400,
    virtualPrice: 200,
    batchPlanPrice: 1000,
    includePhysical: true,
    includeVirtual: true,
    includeBatch: true,
  });
  assert.equal(mega.tier, 'mega_combo');
  assert.equal(mega.discountPercent, 20);
  assert.equal(mega.subtotal, 1600);
  assert.equal(mega.discountAmount, 320);
  assert.equal(mega.finalAmount, 1280);
});

test('computeGstInvoiceBreakdown applies 0% HSN 4901 for physical books and 18% inclusive for digital/fees', () => {
  const phys = computeGstInvoiceBreakdown(450, 'physical_book');
  assert.equal(phys.hsnSac, '4901');
  assert.equal(phys.gstRatePercent, 0);
  assert.equal(phys.taxableValue, 450);
  assert.equal(phys.totalTax, 0);

  const fee = computeGstInvoiceBreakdown(1180, 'fee_receipt');
  assert.equal(fee.hsnSac, '999293');
  assert.equal(fee.gstRatePercent, 18);
  assert.equal(fee.taxableValue, 1000);
  assert.equal(fee.cgstAmount, 90);
  assert.equal(fee.sgstAmount, 90);
  assert.equal(fee.totalTax, 180);
  assert.equal(fee.grandTotal, 1180);

  const virt = computeGstInvoiceBreakdown(236, 'virtual_book');
  assert.equal(virt.hsnSac, '490199');
  assert.equal(virt.gstRatePercent, 18);
  assert.equal(virt.taxableValue, 200);
  assert.equal(virt.totalTax, 36);

  const combo = computeGstInvoiceBreakdown(590, 'combo_bundle');
  assert.equal(combo.hsnSac, '490199');
  assert.equal(combo.taxableValue, 500);
  assert.equal(combo.totalTax, 90);
});

test('computeBatchAndAllIndiaPercentile computes both All-India and Batch rank/percentiles', () => {
  const entries = [
    { userId: 'u1', batch: 'Batch A', score: 98 },
    { userId: 'u2', batch: 'Batch B', score: 95 },
    { userId: 'u3', batch: 'Batch A', score: 90 },
    { userId: 'u4', batch: 'Batch A', score: 85 },
    { userId: 'u5', batch: 'Batch B', score: 80 },
    // Duplicate lower attempt for u3 should be ignored in favor of best score
    { userId: 'u3', batch: 'Batch A', score: 70 },
  ];

  const stats = computeBatchAndAllIndiaPercentile(entries, 'u3', 'Batch A');
  assert.equal(stats.allIndiaRank, 3);
  assert.equal(stats.allIndiaTotal, 5);
  assert.equal(stats.allIndiaPercentile, 50);
  assert.equal(stats.batchRank, 2);
  assert.equal(stats.batchTotal, 3);
  assert.equal(stats.batchPercentile, 50);
});

test('computeCbtSectionTimeAnalytics computes per-section time, avg seconds, and accuracy', () => {
  const questions = [
    { section: 'Reasoning', correctAnswer: 'A' },
    { section: 'Reasoning', correctAnswer: 'B' },
    { section: 'English', correctAnswer: 'C' },
    { section: 'English', correctAnswer: 'D' },
  ];
  const answers = { 0: 'A', 1: 'C', 2: 'C' };
  const secTime = { Reasoning: 120, English: 90 };

  const rows = computeCbtSectionTimeAnalytics(questions, answers, secTime);
  assert.equal(rows.length, 2);

  const reasoning = rows.find((r) => r.section === 'Reasoning')!;
  assert.equal(reasoning.attempted, 2);
  assert.equal(reasoning.correct, 1);
  assert.equal(reasoning.wrong, 1);
  assert.equal(reasoning.accuracyPct, 50);
  assert.equal(reasoning.timeMinutes, 2);
  assert.equal(reasoning.avgSecPerQuestion, 60);

  const english = rows.find((r) => r.section === 'English')!;
  assert.equal(english.attempted, 1);
  assert.equal(english.correct, 1);
  assert.equal(english.accuracyPct, 100);
  assert.equal(english.timeMinutes, 1.5);
});

test('computeCouponUsageAnalytics aggregates valid orders and excludes cancelled/refunded', () => {
  const analytics = computeCouponUsageAnalytics([
    { couponCode: 'RP20', amountPaid: 400, discountAmount: 100, status: 'Approved' },
    { couponCode: 'rp20', amountPaid: 320, discountAmount: 80, status: 'Dispatched' },
    { couponCode: 'RP20', amountPaid: 500, discountAmount: 120, status: 'Refunded' },
    { couponCode: 'FREE50', amountPaid: 200, discountAmount: 50, status: 'Cancelled' },
    { couponCode: '', amountPaid: 300, status: 'Approved' },
  ]);

  assert.equal(analytics['RP20'].redemptions, 2);
  assert.equal(analytics['RP20'].revenueGenerated, 720);
  assert.equal(analytics['RP20'].totalDiscountGiven, 180);
  assert.equal(analytics['FREE50'], undefined);
});

test('findLowStockBooks flags active physical/both books under threshold and ignores virtual/inactive', () => {
  const books = [
    { id: '1', formatType: 'physical', stockQty: 4, isActive: true },
    { id: '2', formatType: 'both', stockQty: 10, isActive: true },
    { id: '3', formatType: 'virtual', stockQty: 0, isActive: true },
    { id: '4', formatType: 'physical', stockQty: 2, isActive: false },
    { id: '5', formatType: 'both', stockQty: 9, isActive: true },
  ];
  const low = findLowStockBooks(books, 10);
  assert.deepEqual(
    low.map((b) => b.id),
    ['1', '5']
  );
});

test('formatTypingPassageOptionLabel strips Master Passage prefix cleanly', () => {
  const label = formatTypingPassageOptionLabel(
    'Master Passage: Parliament Editorial 04',
    420,
    2180,
    'Hard',
    '🔒 ',
    ' • Batch A'
  );
  assert.ok(!label.includes('Master Passage'), `Unexpected prefix in: ${label}`);
  assert.equal(label, '🔒 Parliament Editorial 04 (420 Words • 2180 Chars (Strokes) • Hard • Batch A)');
});

test('parseDurationToSeconds & formatDurationClock parse flexible time formats cleanly', () => {
  assert.equal(parseDurationToSeconds('07m 45s', 'sec'), 465);
  assert.equal(parseDurationToSeconds('10 min', 'min'), 600);
  assert.equal(parseDurationToSeconds('08:30', 'sec'), 510);
  assert.equal(parseDurationToSeconds(10, 'min'), 600);
  assert.equal(formatDurationClock(465), '07m 45s');
  assert.equal(formatDurationClock(600), '10m');
  assert.equal(formatDurationClock(0), '—');
});

test('computeLeaderboardDualSpeeds computes Exercise Name + Submitted-Time WPM + Allotted-Time WPM', () => {
  // User finished a 10-min test in 8m 00s with 40 WPM allotted speed -> 50 WPM actual submitted-time speed
  const derived = computeLeaderboardDualSpeeds({
    ExamName: 'SSC Steno | Parliament Debate 07',
    NetSpeed: 40,
    TimeDuration: '10 min',
    TimeUsed: '08m 00s',
  });
  assert.equal(derived.exerciseName, 'Parliament Debate 07');
  assert.equal(derived.ruleName, 'SSC Steno');
  assert.equal(derived.allottedSpeed, 40);
  assert.equal(derived.submittedSpeed, 50);
  assert.equal(derived.timeUsedLabel, '08m');
  assert.equal(derived.timeAllottedLabel, '10m');

  // Explicit UserTimeNetSpeed takes precedence when present
  const explicit = computeLeaderboardDualSpeeds({
    PassageTitle: 'Master Passage: Legal Court Dictation 12',
    ExamRule: 'High Court Rule',
    NetSpeed: 42.5,
    UserTimeNetSpeed: 54.2,
    TimeDuration: '10 min',
    TimeUsed: '07m 50s',
  });
  assert.equal(explicit.exerciseName, 'Legal Court Dictation 12');
  assert.equal(explicit.ruleName, 'High Court Rule');
  assert.equal(explicit.allottedSpeed, 42.5);
  assert.equal(explicit.submittedSpeed, 54.2);
  assert.equal(explicit.timeUsedLabel, '07m 50s');
});
