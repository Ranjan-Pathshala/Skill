import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FREE_SAMPLE_PASSAGES,
  evaluateSampleTypingAttempt,
} from './freeSampleTyping.ts';
import {
  HINDI_SELFCHECK_SAMPLES,
  checkHindiFontGlyphReadiness,
  normalizeHindiLayoutCheckMode,
} from './examDiagnostics2026.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('freeSampleTyping computes accurate WPM, error count, and qualification for English & Hindi', () => {
  const enText = FREE_SAMPLE_PASSAGES.english.text;
  const first40Words = enText.split(/\s+/).slice(0, 40).join(' ');
  const enRes = evaluateSampleTypingAttempt({
    passageText: enText,
    typedText: first40Words,
    elapsedSeconds: 60,
    language: 'english',
  });
  assert.equal(enRes.typedWordsCount, 40);
  assert.equal(enRes.errorWordsCount, 0);
  assert.equal(enRes.accuracyPct, 100);
  assert.ok(enRes.netWpm >= 35);
  assert.equal(enRes.qualification.qualified, true);
  assert.equal(enRes.qualification.label, 'Qualified');

  const withErrors = evaluateSampleTypingAttempt({
    passageText: enText,
    typedText: 'Discipline wrong wrong practice',
    elapsedSeconds: 60,
    language: 'english',
  });
  assert.equal(withErrors.correctWordsCount, 1);
  assert.equal(withErrors.errorWordsCount, 3);
  assert.equal(withErrors.accuracyPct, 25);
  assert.equal(withErrors.qualification.qualified, false);

  const hiRes = evaluateSampleTypingAttempt({
    passageText: FREE_SAMPLE_PASSAGES.hindi.text,
    typedText: FREE_SAMPLE_PASSAGES.hindi.text.split(/\s+/).slice(0, 34).join(' '),
    elapsedSeconds: 60,
    language: 'hindi',
  });
  assert.equal(hiRes.language, 'hindi');
  assert.equal(hiRes.errorWordsCount, 0);
  assert.equal(hiRes.accuracyPct, 100);
});

test('Hindi pre-test checker covers Mangal InScript, Remington Gail, and KrutiDev 010', () => {
  assert.equal(normalizeHindiLayoutCheckMode('mangal'), 'mangal');
  assert.equal(normalizeHindiLayoutCheckMode('remington'), 'remington');
  assert.equal(normalizeHindiLayoutCheckMode('krutidev'), 'krutidev');
  assert.equal(normalizeHindiLayoutCheckMode('unknown'), 'mangal');

  assert.ok(HINDI_SELFCHECK_SAMPLES.mangal.sample.length > 0);
  assert.ok(HINDI_SELFCHECK_SAMPLES.remington.sample.length > 0);
  assert.ok(HINDI_SELFCHECK_SAMPLES.krutidev.sample.length > 0);

  const remOk = checkHindiFontGlyphReadiness('कार्यालय आदेश', 'remington');
  assert.equal(remOk.ready, true);
  assert.match(remOk.statusLabel, /Remington Gail/i);

  const remWrong = checkHindiFontGlyphReadiness('asdfg', 'remington');
  assert.equal(remWrong.ready, false);
  assert.match(remWrong.statusLabel, /Remington Gail/i);

  const typingHtml = read('src/templates/views/typingtest.html');
  assert.ok(typingHtml.includes('<option value="mangal">'));
  assert.ok(typingHtml.includes('<option value="remington">'));
  assert.ok(typingHtml.includes('<option value="krutidev">'));
});

test('Dashboard unifies priority plan/expiry notices into one container above the hero', () => {
  const dashHtml = read('src/templates/views/dashboard.html');
  assert.ok(dashHtml.includes('id="dashboard-priority-notice-slot"'));
  const slotIdx = dashHtml.indexOf('id="dashboard-priority-notice-slot"');
  const heroIdx = dashHtml.indexOf('class="dashboard-welcome rp-saas-dash-hero"');
  assert.ok(slotIdx > -1 && heroIdx > -1 && slotIdx < heroIdx);

  const subExpiryMatches = dashHtml.match(/id="subscription-expiry-reminder-banner"/g) || [];
  assert.equal(subExpiryMatches.length, 1);
  assert.ok(dashHtml.indexOf('id="subscription-expiry-reminder-banner"') < heroIdx);
});

test('Dead rp-showcase marquee CSS is removed while preserving bottom CTA', () => {
  const css = read('src/styles/theme-polish.css');
  assert.ok(!css.includes('.rp-showcase-marquee-viewport'));
  assert.ok(!css.includes('.rp-showcase-filter-btn'));
  assert.ok(!css.includes('.rp-showcase-step-btn'));
  assert.ok(css.includes('.rp-showcase-bottom-cta'));
});

test('Public plans, free sample modal CTA, and static GitHub Pages SEO files exist cleanly', () => {
  const authHtml = read('src/templates/views/auth.html');
  assert.ok(authHtml.includes('id="auth-public-plans-section"'));
  assert.ok(authHtml.includes('data-rp-click="open-free-sample-test"'));
  assert.ok(!/\bon[a-z]+\s*=/i.test(authHtml), 'auth.html must stay free of inline event handlers');

  const robots = read('public/robots.txt');
  assert.ok(robots.includes('User-agent: *'));
  assert.ok(robots.includes('Allow: /'));
  assert.ok(robots.includes('Sitemap:'));

  const sitemap = read('public/sitemap.xml');
  assert.ok(sitemap.includes('<urlset'));
  assert.ok(sitemap.includes('<loc>'));
});

test('30s dictation preview helpers compute pace intervals, speech rates, and word lists cleanly', async () => {
  const {
    DICTATION_PREVIEW_PASSAGES,
    getDictationWordIntervalMs,
    getSpeechRateForDictationWpm,
    splitDictationPreviewWords,
  } = await import('./freeSampleDictation.ts');

  assert.ok(splitDictationPreviewWords(DICTATION_PREVIEW_PASSAGES.english.text).length >= 25);
  assert.ok(splitDictationPreviewWords(DICTATION_PREVIEW_PASSAGES.hindi.text).length >= 20);
  assert.ok(getDictationWordIntervalMs(60) > getDictationWordIntervalMs(80));
  assert.ok(getDictationWordIntervalMs(80) > getDictationWordIntervalMs(100));
  assert.ok(getSpeechRateForDictationWpm(60) < getSpeechRateForDictationWpm(100));
});

test('Public FAQ, support bar, dictation preview button, live URLs, and dead-route cleanup are intact', () => {
  const authHtml = read('src/templates/views/auth.html');
  assert.ok(authHtml.includes('id="auth-public-faq-section"'));
  assert.ok(authHtml.includes('id="auth-public-contact-bar"'));
  assert.ok(!authHtml.includes('ranjan21104@gmail.com'), 'personal workspace email must not appear in public auth.html');
  assert.ok(!authHtml.includes('2003aranjan@gmail.com'), 'owner-only superadmin email must not appear in public auth.html');
  assert.ok(authHtml.includes('data-rp-click="open-free-dictation-preview"'));

  const codeGs = read('backend/Code.gs');
  assert.ok(!codeGs.includes("case 'getExamDraft':"), 'unused external getExamDraft route must be removed');
  assert.ok(codeGs.includes('function handleGetExamDraft('), 'internal handleGetExamDraft helper must remain for getDashboardData');

  const indexHtml = read('index.html');
  const robots = read('public/robots.txt');
  const sitemap = read('public/sitemap.xml');
  assert.ok(!indexHtml.includes('ais-pre-'), 'index.html should use canonical live URL instead of preview URL');
  assert.ok(!robots.includes('ais-pre-'), 'robots.txt should use canonical live URL instead of preview URL');
  assert.ok(!sitemap.includes('ais-pre-'), 'sitemap.xml should use canonical live URL instead of preview URL');

  const css = read('src/styles/theme-polish.css');
  assert.ok(!css.includes('.rp-dash-quick-launch-grid'));
  assert.ok(!css.includes('.rp-weekly-trend-empty'));
  assert.ok(!css.includes('.rp-combined-presets-bar'));
  assert.ok(css.includes('content-visibility: auto'));
});
