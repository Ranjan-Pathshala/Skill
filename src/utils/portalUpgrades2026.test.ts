import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  remapHindiKey,
  normalizeHindiKeyboardLayout,
  getHindiLayoutSummary,
} from './hindiKeyboardRemapper';
import { computeSscMistakeBreakdown } from './sscMistakeBreakdown';
import {
  validateIndianPincode,
  computeBookShippingBreakdown,
  buildCourierPackingSlipHtml,
} from './bookShipping';
import {
  nextCbtLanguageMode,
  getCbtLanguageButtonLabel,
  formatCbtQuestionDisplay,
  enrichCbtSectionBreakdownWithNegativeMarks,
} from './cbtBilingualHelper';

test('Hindi Keyboard Remapper supports System IME passthrough, Remington GAIL, Kruti Dev 010, and InScript', () => {
  assert.equal(normalizeHindiKeyboardLayout('remington'), 'remington_gail');
  assert.equal(normalizeHindiKeyboardLayout('krutidev'), 'krutidev_010');
  assert.equal(normalizeHindiKeyboardLayout('inscript'), 'inscript');
  assert.equal(normalizeHindiKeyboardLayout('unknown'), 'system');

  // System IME passes through unhandled
  assert.equal(remapHindiKey('d', 'KeyD', false, 'system'), null);
  // Modifiers & Space pass through unhandled
  assert.equal(remapHindiKey(' ', 'Space', false, 'remington_gail'), null);
  assert.equal(remapHindiKey('c', 'KeyC', false, 'remington_gail', true), null);

  // Remington GAIL & Kruti Dev 010 core Devanagari key mappings
  assert.equal(remapHindiKey('d', 'KeyD', false, 'remington_gail')?.text, 'क');
  assert.equal(remapHindiKey('k', 'KeyK', false, 'remington_gail')?.text, 'ा');
  assert.equal(remapHindiKey('A', 'KeyA', true, 'remington_gail')?.text, '।');
  assert.equal(remapHindiKey('g', 'KeyG', false, 'krutidev_010')?.text, 'ह');

  // InScript core Devanagari key mappings
  assert.equal(remapHindiKey('k', 'KeyK', false, 'inscript')?.text, 'क');
  assert.equal(remapHindiKey('e', 'KeyE', false, 'inscript')?.text, 'ा');
  assert.equal(remapHindiKey('d', 'KeyD', false, 'inscript')?.text, '्');

  const summary = getHindiLayoutSummary('remington_gail');
  assert.ok(summary.cheatSheet.length >= 3);
});

test('SSC Mistake Breakdown separates Full Mistakes (1.0x) and Half Mistakes (0.5x) accurately', () => {
  const res = computeSscMistakeBreakdown(
    {
      omission: 3,
      extra: 2,
      spelling: 4,
      wrong: 1,
      para: 1,
      punct: 4,
      capital: 2,
      singularPlural: 2,
      verbForm: 0,
      spacing: 2,
    },
    800,
  );
  // Full = 3 + 2 + 4 + 1 + 1 = 11; Half = 4 + 2 + 2 + 0 + 2 = 10 -> 5 full equivalent
  assert.equal(res.fullMistakes, 11);
  assert.equal(res.halfMistakes, 10);
  assert.equal(res.halfMistakesAsFull, 5);
  assert.equal(res.weightedMistakes, 16);
  // 16 / 800 * 100 = 2.0%
  assert.equal(res.sscErrorPercent, 2);
});

test('Book Shipping validates Indian 6-digit pincode, computes shipping summary, and renders safe courier packing slip', () => {
  assert.equal(validateIndianPincode('800001').valid, true);
  assert.equal(validateIndianPincode(' 110001 ').normalized, '110001');
  assert.equal(validateIndianPincode('012345').valid, false);
  assert.equal(validateIndianPincode('12345').valid, false);

  const phys = computeBookShippingBreakdown(350, 'physical', {
    freeDeliveryThresholdInr: 499,
    standardShippingFeeInr: 40,
  });
  assert.equal(phys.requiresPhysicalDelivery, true);
  assert.equal(phys.shippingFeeInr, 40);
  assert.equal(phys.totalPayableInr, 390);
  assert.equal(phys.amountToFreeDeliveryInr, 149);

  const virt = computeBookShippingBreakdown(199, 'virtual');
  assert.equal(virt.requiresPhysicalDelivery, false);
  assert.equal(virt.shippingFeeInr, 0);

  const slip = buildCourierPackingSlipHtml({
    orderId: 'ORD-901',
    bookTitle: 'SSC Steno Master <Script>',
    formatType: 'combo',
    shippingName: 'Raju Kumar',
    shippingPhone: '9876543210',
    shippingAddress: 'Boring Road',
    shippingCity: 'Patna',
    shippingState: 'Bihar',
    shippingPincode: '800001',
    courierName: 'India Post',
    trackingNumber: 'ER123456789IN',
    amount: 499,
  });
  assert.ok(slip.includes('ORD-901'));
  assert.ok(slip.includes('800001'));
  assert.ok(slip.includes('India Post'));
  assert.ok(!slip.includes('<Script>'));
});

test('CBT Bilingual Helper cycles EN -> HI -> BOTH and calculates Negative Marks Lost per section', () => {
  assert.equal(nextCbtLanguageMode('EN'), 'HI');
  assert.equal(nextCbtLanguageMode('HI'), 'BOTH');
  assert.equal(nextCbtLanguageMode('BOTH'), 'EN');
  assert.ok(getCbtLanguageButtonLabel('BOTH').includes('EN + हिंदी'));

  const q = {
    q: 'Capital of India?',
    qHi: 'भारत की राजधानी?',
    options: ['Delhi', 'Mumbai'],
    optionsHi: ['दिल्ली', 'मुंबई'],
    ans: 0,
  };
  const bothDisplay = formatCbtQuestionDisplay(q, 'BOTH');
  assert.equal(bothDisplay.hasHindiVariant, true);
  assert.equal(bothDisplay.stemPrimary, 'Capital of India?');
  assert.equal(bothDisplay.stemSecondary, 'भारत की राजधानी?');
  assert.equal(bothDisplay.options[0].primary, 'Delhi');
  assert.equal(bothDisplay.options[0].secondary, 'दिल्ली');

  const secRows = enrichCbtSectionBreakdownWithNegativeMarks(
    [
      { name: 'English', startIdx: 0, endIdx: 1 },
      { name: 'GK', startIdx: 2, endIdx: 3 },
    ],
    [
      { ans: 0 },
      { ans: 1 },
      { ans: 2 },
      { ans: 0 },
    ],
    { 0: 0, 1: 0, 2: 1 }, // Q0 right, Q1 wrong, Q2 wrong, Q3 unattempted
    0.25,
    { English: 40, GK: 20 },
  );

  assert.equal(secRows[0].correct, 1);
  assert.equal(secRows[0].wrong, 1);
  assert.equal(secRows[0].negativeMarksLost, 0.25);
  assert.equal(secRows[1].correct, 0);
  assert.equal(secRows[1].wrong, 1);
  assert.equal(secRows[1].unattempted, 1);
  assert.equal(secRows[1].negativeMarksLost, 0.25);
});

test('Evaluation Rules Studio explicitly excludes 1-Click Official Exam Rule Presets and auto-expands parameters', () => {
  const adminHtml = fs.readFileSync(
    path.resolve(process.cwd(), 'src/templates/views/admin.html'),
    'utf-8',
  );
  const apiJs = fs.readFileSync(
    path.resolve(process.cwd(), 'src/features/apiAndCore.js'),
    'utf-8',
  );
  assert.ok(!/1-Click Official Exam Rule Presets/i.test(adminHtml));
  assert.ok(adminHtml.includes('id="admin-eval-full-params-wrapper"'));
  assert.ok(/id="admin-eval-full-params-wrapper"[^>]*display:\s*flex/i.test(adminHtml));
  assert.match(apiJs, /toggleAdminEvalFullParameters\(true\)/);
});

test('Workstreams 2-4 wiring verified across Code.gs and feature modules', () => {
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf-8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf-8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf-8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf-8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf-8');
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf-8');

  // Code.gs contracts: LockService busy flag, resolveOverdueStaffShift, online-only shifts (no DeskTag), strict 6-digit PIN, handleGetAdminData slices
  assert.match(codeGs, /retryAfterMs:\s*2500/);
  assert.match(codeGs, /function handleResolveOverdueStaffShift\(/);
  assert.match(codeGs, /'resolveOverdueStaffShift':\s*true/);
  assert.match(codeGs, /\^\[1-9\]\[0-9\]\{5\}\$/);
  assert.doesNotMatch(codeGs, /Office Desk \/ Room Tag/);
  assert.match(codeGs, /canSeeEvalSlice/);

  // Feature modules contracts
  assert.match(adminJs, /export async function resolveOverdueStaffShift\(/);
  assert.match(typingJs, /id="test-hindi-keyboard-layout-select"/);
  assert.match(typingJs, /id="test-live-highlight-toggle-btn"/);
  assert.match(typingJs, /id="ssc-full-half-mistake-breakdown-card"/);
  assert.match(typingJs, /test-para-align-warning/);
  assert.match(bookJs, /validateIndianPincode/);
  assert.match(bookJs, /openCourierPackingSlipModal/);
  assert.match(cbtJs, /nextCbtLanguageMode/);
  assert.match(cbtJs, /Neg Marks Lost/);
  assert.match(mediaJs, /isDirectAudioStream/);
});
