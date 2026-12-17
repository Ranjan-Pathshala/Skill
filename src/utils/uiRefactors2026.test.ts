import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSkillTypingMinGrossStrokes,
  formatTypingPassageOptionLabel,
  formatTypingWizardDateLabel,
} from './enterpriseHelpers.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Skill Typing Min Gross Strokes helper honors 0%, explicit percentage, and targetWpm * duration * 5', () => {
  const zeroRule = computeSkillTypingMinGrossStrokes(2000, { minGrossStrokePct: 0 }, 10);
  assert.equal(zeroRule.requiredStrokes, 0);
  assert.equal(zeroRule.label, 'None (0%)');
  assert.equal(zeroRule.isActive, false);

  const pctRule = computeSkillTypingMinGrossStrokes(2000, { minGrossStrokePct: 85 }, 10);
  assert.equal(pctRule.requiredStrokes, 1700);
  assert.equal(pctRule.label, '1700 (85%)');
  assert.equal(pctRule.isActive, true);

  const wpmRule = computeSkillTypingMinGrossStrokes(2500, { minGrossStrokePct: 0, targetWpm: 35, timeLimit: 10 }, 10);
  assert.equal(wpmRule.requiredStrokes, 1750);
  assert.equal(wpmRule.label, '1750 (35 WPM × 10m × 5)');
  assert.equal(wpmRule.isActive, true);
});

test('Skill Typing Wizard date formatting & passage option label helpers', () => {
  assert.equal(formatTypingWizardDateLabel('2026-12-17'), '17 Dec 2026');
  assert.equal(formatTypingWizardDateLabel('2026-01-05T10:30:00Z'), '5 Jan 2026');
  assert.equal(formatTypingWizardDateLabel('-'), '-');

  const lbl = formatTypingPassageOptionLabel('Master Passage: Legal Petition', 320, 1780, 'Medium');
  assert.equal(lbl, 'Legal Petition (320 Words • 1780 Strokes • Medium)');
});

test('Parts 1-4: CBT Portal timer sync, Section Q101-Q200 bounds, Live Palette neutral gray & flex split, Saved MCQs guards', () => {
  const cbtJs = read('src/features/cbtArena.js');
  const cbtHtml = read('src/templates/views/cbttest.html');
  const commJs = read('src/features/communityAndAnalytics.js');
  const examsCss = read('src/styles/exams.css');

  assert.ok(cbtJs.includes('export function getCbtResolvedTimerAndSectionsMeta('));
  assert.ok(cbtJs.includes("window.__cbtNotebookMode = 'all'"));
  assert.ok(!cbtJs.includes('Add Custom MCQ'), 'Saved MCQs empty state must not mention broken Add Custom MCQ');
  assert.ok(cbtJs.includes('btn-cbt-rev-clear-list') && cbtJs.includes('btn-cbt-rev-practice-quiz'));
  assert.ok(cbtJs.includes('syncCbtRevisionBulkBar'));
  assert.ok(cbtJs.includes('#cbd5e1'), 'Unvisited palette questions should use neutral gray instead of solid blue');
  assert.ok(cbtHtml.includes('id="cbt-ssc-an-notvis"') && cbtHtml.includes('id="cbt-tools-practice-helpers"'));
  assert.ok(cbtHtml.includes('placeholder="Search mock exams..."'));
  assert.ok(commJs.includes('Stay in Test') && commJs.includes('Exit Without Submitting'));
  assert.ok(examsCss.includes('.cbt-question-stage') && examsCss.includes('max-width: 768px'));
});

test('Parts 5-6: Touch-Typing Studio copy, ON/OFF speech toggles, ascending sort & 160/280ms heatmap thresholds', () => {
  const learnHtml = read('src/templates/views/learningtyping.html');
  const videoJs = read('src/features/videoAndTutor.js');
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.ok(learnHtml.includes('Start Typing Drill'));
  assert.ok(learnHtml.includes('id="learning-passages-sort-select"'));
  assert.ok(learnHtml.includes('id="learn-accuracy"') && learnHtml.includes('>—</div>'));
  assert.ok(learnHtml.includes('id="learn-submit-result-btn"') && learnHtml.includes('disabled'));
  assert.ok(learnHtml.includes('&lt;160ms') && learnHtml.includes('160–280ms') && learnHtml.includes('&gt;280ms'));
  assert.ok(videoJs.includes('avgMs < 160') && videoJs.includes('avgMs <= 280'));
  assert.ok(videoJs.includes('toggleLearningStudioSpeechButton'));
  assert.ok(mediaJs.includes('openLearningStudioPracticeScreen'));
});

test('Parts 7-8: Skill Typing Wizard Monday calendar, 3-card Step 5, accurate Copy-Paste labels, Live Header telemetry & collapsed Hall Noise', () => {
  const typingHtml = read('src/templates/views/typingtest.html');
  const typingJs = read('src/features/typingAndEvaluation.js');
  const coreModalsHtml = read('src/templates/modals/core-modals.html');
  const mediaJs = read('src/features/mediaAndDictation.js');
  const examsCss = read('src/styles/exams.css');

  assert.ok(!typingHtml.toLowerCase().includes('subtab'), 'Wizard UI must not expose internal word subtab');
  assert.ok(typingHtml.includes('id="typing-medium-quick-pills"') && typingHtml.includes('selectTypingMediumQuick'));
  assert.ok(typingJs.includes('<div>Mo</div><div>Tu</div><div>We</div><div>Th</div><div>Fr</div><div>Sa</div><div>Su</div>'));
  assert.ok(typingJs.includes('computeSkillTypingMinGrossStrokes(text.length, rules, totalDuration)'));
  assert.ok(typingJs.includes('Passage &amp; Timing') && typingJs.includes('Scoring &amp; Passing Criteria') && typingJs.includes('Keyboard &amp; Display Policies'));
  assert.ok(!typingJs.includes('Copy-Paste Blocked: ${(rules.copyPasteMode'), 'Must not invert copyPasteMode yes into Blocked');

  assert.ok(coreModalsHtml.includes('id="test-header-live-progress"') && coreModalsHtml.includes('id="test-header-inline-wpm"'));
  assert.ok(coreModalsHtml.includes('id="status-bar-hall-options-wrap"'));
  assert.ok(mediaJs.includes("document.getElementById('status-bar-hall-options-wrap')"));
  assert.ok(examsCss.includes('#active-test-modal > .modal-content > .global-watermark-layer'));
});

test('Scorecard buildSectionWiseMistakeComparisonHtml defines all mistake list variables cleanly', () => {
  const typingJs = read('src/features/typingAndEvaluation.js');
  const fnIdx = typingJs.indexOf('export function buildSectionWiseMistakeComparisonHtml');
  assert.ok(fnIdx > 0, 'buildSectionWiseMistakeComparisonHtml must exist');
  const fnSnippet = typingJs.slice(fnIdx, fnIdx + 4500);
  assert.ok(fnSnippet.includes('const correctList ='), 'correctList must be defined');
  assert.ok(fnSnippet.includes('const multiMistakeList ='), 'multiMistakeList must be defined');
  assert.ok(fnSnippet.includes('const totalMistakeItems ='), 'totalMistakeItems must be defined');
});
