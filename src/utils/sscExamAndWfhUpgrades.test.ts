import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { normalizeStaffWorkMode } from './permissions.ts';
import {
  applyTypingExamDisciplineOverrides,
  checkHindiFontGlyphReadiness,
  computeKdphAndDestTarget,
} from './examDiagnostics2026.ts';
import {
  generateBilingualCbtCsvTemplate,
  getCbtPreExamBlueprint,
  looksLikeBilingualCbtCsv,
  parseBilingualCbtCsv,
} from './cbtBilingualCsv.ts';
import { parseCbtQuestionsPayload } from './cbtParser.ts';
import { computeExamReadinessSummary } from './examTracker2026.ts';

const readText = (relPath: string): string =>
  fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

test('normalizeStaffWorkMode maps Office, WFH, Hybrid and legacy aliases accurately', () => {
  assert.equal(normalizeStaffWorkMode('Office'), 'Office');
  assert.equal(normalizeStaffWorkMode('Offline'), 'Office');
  assert.equal(normalizeStaffWorkMode('WFH'), 'WFH');
  assert.equal(normalizeStaffWorkMode('Home'), 'WFH');
  assert.equal(normalizeStaffWorkMode('Online'), 'WFH');
  assert.equal(normalizeStaffWorkMode('Hybrid'), 'Hybrid');
  assert.equal(normalizeStaffWorkMode('Both'), 'Hybrid');
  assert.equal(normalizeStaffWorkMode(''), '');
});

test('computeKdphAndDestTarget computes exact KDPH, KDP5, and 2000-stroke DEST progress', () => {
  const res15 = computeKdphAndDestTarget(2000, 15, 2000);
  assert.equal(res15.kdph, 8000);
  assert.equal(res15.kdp5, 667);
  assert.equal(res15.remainingStrokes, 0);
  assert.equal(res15.progressPct, 100);
  assert.equal(res15.passesTarget, true);

  const partial = computeKdphAndDestTarget(1000, 10, 2000);
  assert.equal(partial.kdph, 6000);
  assert.equal(partial.remainingStrokes, 1000);
  assert.equal(partial.progressPct, 50);
  assert.equal(partial.passesTarget, false);
});

test('checkHindiFontGlyphReadiness validates Mangal Devanagari & KrutiDev ASCII modes', () => {
  const mangalOk = checkHindiFontGlyphReadiness('भारत लोकतंत्र न्यायालय', 'mangal');
  assert.equal(mangalOk.ready, true);

  const mangalWrong = checkHindiFontGlyphReadiness('asdfghjkl', 'mangal');
  assert.equal(mangalWrong.ready, false);

  const krutiOk = checkHindiFontGlyphReadiness('dk;kZy; vkns\'k', 'krutidev');
  assert.equal(krutiOk.ready, true);

  const krutiWrong = checkHindiFontGlyphReadiness('कार्यालय आदेश', 'krutidev');
  assert.equal(krutiWrong.ready, false);
});

test('applyTypingExamDisciplineOverrides enforces Strict Exam Lock and High Court Punctuation without mutating base rule', () => {
  const baseRule = {
    highlightMode: 'word',
    showLiveWpm: true,
    hideLiveWpm: false,
    copyPasteMode: 'yes',
    funcKeysMode: 'yes',
    punctRuleMode: 'ignore',
  };
  const updated = applyTypingExamDisciplineOverrides(baseRule, {
    strictExamLock: true,
    strictPunctuation: true,
  });

  assert.equal(baseRule.highlightMode, 'word');
  assert.equal(updated.highlightMode, 'off');
  assert.equal(updated.showLiveWpm, false);
  assert.equal(updated.hideLiveWpm, true);
  assert.equal(updated.copyPasteMode, 'no');
  assert.equal((updated as Record<string, unknown>).copyPasteRestricted, true);
  assert.equal(updated.funcKeysMode, 'no');
  assert.equal(updated.punctRuleMode, 'all');
  assert.equal(updated.strictExamLockApplied, true);
});

test('parseBilingualCbtCsv parses RFC-4180 quoted commas, EN/HI columns, split passages & integrates with parseCbtQuestionsPayload', () => {
  const csv = [
    'Section,Question_EN,Question_HI,OptA_EN,OptA_HI,OptB_EN,OptB_HI,OptC_EN,OptC_HI,OptD_EN,OptD_HI,Answer,Explanation,Passage_EN,Passage_HI,Layout',
    '"English, Cloze","Fill blank (1), accurately.","रिक्त स्थान (1) भरें।",diligent,परिश्रमी,lazy,आलसी,late,देर,weak,कमजोर,A,"Diligent fits context.","Shorthand, when practiced daily, builds speed.","दैनिक अभ्यास से गति बढ़ती है।",split',
  ].join('\n');

  assert.equal(looksLikeBilingualCbtCsv(csv), true);
  const parsed = parseBilingualCbtCsv(csv);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].section, 'English, Cloze');
  assert.equal(parsed[0].qEn, 'Fill blank (1), accurately.');
  assert.equal(parsed[0].qHi, 'रिक्त स्थान (1) भरें।');
  assert.deepEqual(parsed[0].optionsEn, ['diligent', 'lazy', 'late', 'weak']);
  assert.deepEqual(parsed[0].optionsHi, ['परिश्रमी', 'आलसी', 'देर', 'कमजोर']);
  assert.equal(parsed[0].correctIndex, 0);
  assert.equal(parsed[0].splitLayout, true);
  assert.equal(parsed[0].layout, 'split');

  const payload = parseCbtQuestionsPayload(csv);
  assert.equal(payload.questions.length, 1);

  const templateCsv = generateBilingualCbtCsvTemplate('ssc_steno_pre');
  const templateParsed = parseBilingualCbtCsv(templateCsv);
  assert.equal(templateParsed.length, 3);
  const bp = getCbtPreExamBlueprint('ssc_steno_pre');
  assert.equal(bp?.totalQuestions, 200);
});

test('computeExamReadinessSummary computes countdown days, qualifying cutoff, and pass streak accurately', () => {
  const summary = computeExamReadinessSummary({
    targetExamKey: 'ssc_steno_d',
    examDateIso: '2026-12-30',
    todayIso: '2026-12-20',
    historyRows: [
      { TestType: 'Audio Test', NetSpeed: 84, AccuracyPercentage: 96.5, Timestamp: '2026-12-19T10:00:00Z' },
      { TestType: 'Typing Test', NetSpeed: 82, AccuracyPercentage: 95.8, Timestamp: '2026-12-18T10:00:00Z' },
      { TestType: 'Audio Test', NetSpeed: 74, AccuracyPercentage: 91.0, Timestamp: '2026-12-17T10:00:00Z' },
      { TestType: 'CBT Mock', MarksObtained: 150, AccuracyPercentage: 80.0, Timestamp: '2026-12-20T10:00:00Z' },
    ],
  });

  assert.equal(summary.daysRemaining, 10);
  assert.equal(summary.targetCutoffPct, 5);
  assert.equal(summary.minWpm, 80);
  assert.equal(summary.consecutivePassStreak, 2);
  assert.equal(summary.recentQualifiedCount, 2);
  assert.equal(summary.totalEvaluatedCount, 3);
  assert.equal(summary.examReadyState, 'ready');
});

test('respects strict scope: Evaluation Rules Studio has NO 1-Click presets, physical Book Store shipping intact, and public/404.html exists', () => {
  const adminHtml = readText('src/templates/views/admin.html');
  const evalStart = adminHtml.indexOf('id="admin-sub-evaluation"');
  const evalEnd = adminHtml.indexOf('id="admin-sub-livetests"');
  assert.ok(evalStart > 0 && evalEnd > evalStart);
  const evalBlock = adminHtml.slice(evalStart, evalEnd);
  assert.doesNotMatch(evalBlock, /bulk-cbt-blueprint-select|1-Click Official Exam Rule/i);

  const bookStoreSrc = readText('src/features/bookStore.js');
  assert.match(bookStoreSrc, /physical|courier|shipping|address/i);
  assert.match(adminHtml, /admin-book-physical-fields/);
  assert.match(adminHtml, /Shipping &amp; Digital Unlock/i);

  assert.equal(fs.existsSync(path.join(process.cwd(), 'public', '404.html')), true);
  const fallback404 = readText('public/404.html');
  assert.match(fallback404, /rp_route=/);
});
