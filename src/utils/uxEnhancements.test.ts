import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildDynamicEvalRulePresets,
  computeBookOrderTimeline,
  evaluateEmailQuotaAlert,
  evaluatePasswordStrength,
  normalizeScorecardDrillWords,
} from './uxEnhancements.ts';

test('evaluatePasswordStrength scores empty, short, fair, good, and strong passwords', () => {
  assert.equal(evaluatePasswordStrength('').score, 0);
  assert.equal(evaluatePasswordStrength('abc').score, 1);
  assert.equal(evaluatePasswordStrength('abc').label, 'Too short');
  assert.equal(evaluatePasswordStrength('abcdefgh').score, 2);
  assert.equal(evaluatePasswordStrength('Abcdefg1').score, 3);
  assert.equal(evaluatePasswordStrength('StrongP@ss1234').score, 4);
  assert.equal(evaluatePasswordStrength('StrongP@ss1234').percent, 100);
});

test('computeBookOrderTimeline maps physical, digital, and terminal statuses accurately', () => {
  const placed = computeBookOrderTimeline('Pending', false);
  assert.equal(placed.isTerminalError, false);
  assert.equal(placed.currentStepIndex, 0);
  assert.equal(placed.steps[0].state, 'active');

  const packed = computeBookOrderTimeline('Approved', false);
  assert.equal(packed.currentStepIndex, 1);
  assert.equal(packed.steps[0].state, 'done');
  assert.equal(packed.steps[1].state, 'active');

  const digitalReady = computeBookOrderTimeline('Approved', true);
  assert.equal(digitalReady.currentStepIndex, 3);
  assert.equal(digitalReady.steps[3].label, 'Ready to Read');

  const shipped = computeBookOrderTimeline('Shipped', false);
  assert.equal(shipped.currentStepIndex, 2);
  assert.equal(shipped.progressPct, 67);

  const delivered = computeBookOrderTimeline('Delivered', false);
  assert.equal(delivered.currentStepIndex, 3);
  assert.equal(delivered.progressPct, 100);

  const rejected = computeBookOrderTimeline('Rejected', false);
  assert.equal(rejected.isTerminalError, true);
  assert.equal(rejected.terminalLabel, 'Rejected');

  const refunded = computeBookOrderTimeline('Refunded', false);
  assert.equal(refunded.isTerminalError, true);
  assert.equal(refunded.terminalLabel, 'Refunded');
});

test('buildDynamicEvalRulePresets derives presets strictly from user rules without mutating them', () => {
  const userRules: Record<string, Record<string, unknown>> = {
    default: { tabType: 'typingtest', examDisplayName: 'Default' },
    ephemeral_learning_once: { tabType: 'typingtest', examDisplayName: 'Learning' },
    audio_ssc_80: { tabType: 'audio', examDisplayName: 'SSC Steno 80 WPM' },
    typingtest_ssc_chsl: {
      tabType: 'typingtest',
      examDisplayName: 'SSC CHSL Typing',
      timeLimit: 15,
      ignoreErrorPct: 7,
      wordCountRule: '5stroke',
    },
    typingtest_hindi_krutidev: {
      tabType: 'typingtest',
      examDisplayName: 'Hindi KrutiDev Court',
      timeLimit: 10,
      ignoreErrorPct: 5,
      medium: 'Hindi',
    },
    typingtest_ssc_chsl_dup: {
      tabType: 'typingtest',
      examDisplayName: 'SSC CHSL Typing',
      timeLimit: 15,
      ignoreErrorPct: 7,
    },
  };
  const snapshot = JSON.stringify(userRules);
  const presets = buildDynamicEvalRulePresets(userRules);

  assert.equal(JSON.stringify(userRules), snapshot, 'Must never mutate user evaluation rules');
  assert.equal(presets.length, 2);
  assert.equal(presets[0].displayName, 'SSC CHSL Typing');
  assert.equal(presets[0].medium, 'English');
  assert.equal(presets[0].timeLimit, 15);
  assert.equal(presets[0].ignoreErrorPct, 7);
  assert.equal(presets[0].wordCountFormula, '5-stroke');

  assert.equal(presets[1].displayName, 'Hindi KrutiDev Court');
  assert.equal(presets[1].medium, 'Hindi');
  assert.deepEqual(buildDynamicEvalRulePresets({}), []);
});

test('evaluateEmailQuotaAlert warns before and at the OTP reserve quota threshold', () => {
  assert.equal(evaluateEmailQuotaAlert(-1).showBanner, false);
  assert.equal(evaluateEmailQuotaAlert(120).showBanner, false);
  assert.equal(evaluateEmailQuotaAlert(55).level, 'low');
  assert.equal(evaluateEmailQuotaAlert(55).showBanner, true);
  assert.equal(evaluateEmailQuotaAlert(35).level, 'critical');
  assert.equal(evaluateEmailQuotaAlert(12).level, 'critical');
  assert.ok(evaluateEmailQuotaAlert(12).message.includes('OTP'));
});

test('normalizeScorecardDrillWords strips counts/punctuation and deduplicates words', () => {
  const fromStr = normalizeScorecardDrillWords('government (3x), constitution, Government!, parliament (2x), a');
  assert.deepEqual(fromStr, ['government', 'constitution', 'parliament']);

  const fromObjs = normalizeScorecardDrillWords([
    { word: 'administration' },
    { expected: 'committee.' },
    { refWord: 'Committee' },
  ]);
  assert.deepEqual(fromObjs, ['administration', 'committee']);
});

test('backend/Code.gs checks Staff 2FA before overwriting active SessionToken or session cache', () => {
  const codeGs = fs.readFileSync(path.join(process.cwd(), 'backend/Code.gs'), 'utf8');
  const start = codeGs.indexOf('function handleLogin(payload, isInternalTrustedCall)');
  const end = codeGs.indexOf('\n  // Send a throttled security alert', start);
  assert.ok(start > 0 && end > start, 'handleLogin body must be found');
  const loginBody = codeGs.slice(start, end);

  const staffCheckIdx = loginBody.indexOf('var staffNeeds2faNow = Boolean(');
  const cacheWriteIdx = loginBody.indexOf("sessPutBatch['ACTIVE_SESS_'");
  const sheetWriteIdx = loginBody.indexOf("'SessionToken': sessionToken,");

  assert.ok(staffCheckIdx > 0, 'staffNeeds2faNow must be computed');
  assert.ok(staffCheckIdx < cacheWriteIdx, 'staffNeeds2faNow must be checked before updating ACTIVE_SESS_ cache');
  assert.ok(staffCheckIdx < sheetWriteIdx, 'staffNeeds2faNow must be checked before overwriting SessionToken in USERS sheet');
  assert.ok(loginBody.includes('if (loginCache && !staffNeeds2faNow)'), 'ACTIVE_SESS_ cache write must be guarded by !staffNeeds2faNow');
  assert.ok(loginBody.includes('if (!staffNeeds2faNow)'), 'USERS SessionToken write must be guarded by !staffNeeds2faNow');
});
