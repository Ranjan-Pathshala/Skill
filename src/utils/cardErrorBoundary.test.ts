import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildCardErrorBoundaryHtml,
  registerCardBoundaryRetryHandler,
  renderCardBoundaryHtml,
  renderSectionBoundary,
  resetCardBoundaryErrorLog,
  rpRetryCardBoundary,
  runSafeCardAction,
} from './cardErrorBoundary.ts';
import { computeCbtSectionTimeAnalytics } from './enterpriseHelpers.ts';

test('renderCardBoundaryHtml isolates throwing cards and escapes XSS payloads', () => {
  resetCardBoundaryErrorLog();
  const okHtml = renderCardBoundaryHtml({ kind: 'Live Test', id: 'lt-1', title: 'SSC Live' }, () => '<div class="ok">Ready</div>');
  assert.equal(okHtml, '<div class="ok">Ready</div>');

  const fallbackHtml = renderCardBoundaryHtml(
    { kind: 'Live Test', id: 'lt-bad', title: '<img src=x onerror=alert(1)>', retryKey: 'livetests' },
    () => {
      throw new TypeError('Malformed startTime');
    }
  );
  assert.ok(fallbackHtml.includes('rp-card-error-boundary'), 'Fallback card must include boundary class');
  assert.ok(!fallbackHtml.includes('<img src=x'), 'Title must be HTML-escaped to prevent XSS');
  assert.ok(fallbackHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), 'Escaped title should appear safely');
  assert.ok(fallbackHtml.includes("rpRetryCardBoundary('livetests', this)"), 'Fallback must wire Retry handler');

  const compactHtml = buildCardErrorBoundaryHtml({
    kind: 'Live Test',
    id: 'lt-compact',
    title: 'Compact Test',
    retryKey: 'dashboard-livetests',
    compact: true,
  });
  assert.ok(compactHtml.includes('is-compact'), 'Compact mode should apply compact layout class');
});

test('renderSectionBoundary catches full-section exceptions and renders reload banner', () => {
  resetCardBoundaryErrorLog();
  const fakeContainer = { innerHTML: '' } as unknown as HTMLElement;
  const ok = renderSectionBoundary(
    fakeContainer,
    { kind: 'Live Tests', title: 'Live Tests paused', retryKey: 'livetests-section' },
    () => {
      throw new Error('Unexpected null list');
    }
  );
  assert.equal(ok, false);
  assert.ok(fakeContainer.innerHTML.includes('rp-card-error-boundary is-section'));
  assert.ok(fakeContainer.innerHTML.includes('Reload Section'));
  assert.ok(fakeContainer.innerHTML.includes("rpRetryCardBoundary('livetests-section', this)"));
});

test('rpRetryCardBoundary clears cached render signatures and triggers registered retry callback', () => {
  let retried = 0;
  registerCardBoundaryRetryHandler('test-retry-grid', () => {
    retried += 1;
  });
  const fakeParent = {
    dataset: {
      rpRenderSig: 'old-sig',
      renderedSig: 'old-stream-sig',
      renderedCount: '12',
    } as Record<string, string | undefined>,
  };
  const fakeBtn = {
    closest: () => fakeParent,
  } as unknown as HTMLElement;

  const didRetry = rpRetryCardBoundary('test-retry-grid', fakeBtn);
  assert.equal(didRetry, true);
  assert.equal(retried, 1);
  assert.equal(fakeParent.dataset.rpRenderSig, undefined);
  assert.equal(fakeParent.dataset.renderedSig, undefined);
  assert.equal(fakeParent.dataset.renderedCount, undefined);
});

test('runSafeCardAction isolates async failures cleanly', async () => {
  let caughtMsg = '';
  const result = await runSafeCardAction(
    'Live Audio Dictation',
    async () => {
      throw new Error('Network aborted');
    },
    (err) => {
      caughtMsg = err instanceof Error ? err.message : String(err);
    }
  );
  assert.equal(result, undefined);
  assert.equal(caughtMsg, 'Network aborted');
});

test('computeCbtSectionTimeAnalytics handles omitted optional arguments safely without throwing', () => {
  const rows = computeCbtSectionTimeAnalytics([{ section: 'GK', correctAnswer: 1 }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].section, 'GK');
  assert.equal(rows[0].attempted, 0);
  assert.equal(rows[0].timeSeconds, 0);
  assert.equal(rows[0].timeMinutes, 0);
});

test('Pre-launch bug fixes & error boundary wiring regressions stay locked in', () => {
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const apiJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const feesJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/feesAndBilling.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

  // 1. Pitman download button safeUrl ReferenceError & URL/JS-arg sanitization locked in
  assert.ok(typingJs.includes('const rawPitmanDlUrl = String(item.ThumbnailUrl || item.ContentOrUrl || item.Url || \'\').trim();'));
  assert.ok(typingJs.includes('const safeUrl = escPitmanJsAttr(sanitizedPitmanDlUrl);') && typingJs.includes('window.rpSanitizeUrl(rawPitmanDlUrl)'));

  // 2. CBT submit section time & percentile crash fixes
  assert.ok(cbtJs.includes('computeCbtSectionTimeAnalytics(cbtQuestionsReview, cbtAnswerMap, cbtSectionSecondsMap)'));
  assert.ok(cbtJs.includes('${sb.timeMinutes} min (${sb.timeSeconds}s)'));
  assert.ok(!cbtJs.includes('sb.minutesSpent'));
  assert.ok(cbtJs.includes('computeBatchAndAllIndiaPercentile(peerCbtRows, String(myUidStr), String(myBatchStr))'));
  assert.ok(cbtJs.includes('rpSanitizeUrl') && cbtJs.includes("from '../utils/formatting.ts'"));
  assert.ok(typingJs.includes("computeBatchAndAllIndiaPercentile(peerRows, String(candidateId || 'GUEST'), String(candidateBatch || 'RP-Trail'))"));

  // 3. Error boundaries wired across Live Tests, Dashboard Live Strip, Materials/Dictation stream, and Book Store
  assert.ok(mediaJs.includes('renderCardBoundaryHtml') && mediaJs.includes('renderSectionBoundary'));
  assert.ok(dashJs.includes('renderCardBoundaryNode') && dashJs.includes('registerCardBoundaryRetryHandler'));
  assert.ok(bookJs.includes('renderCardBoundaryHtml') && bookJs.includes('renderSectionBoundary'));

  // 4. Startup /api/gas-warm deduplicated, Audio dictation ref text sanitized, fees import fixed, instant splash present
  assert.ok(apiJs.includes('window._rpGasWarmSent = true;\n    fetch(\'/api/gas-warm\''));
  assert.ok(mediaJs.includes('STREAM_REF:|CBT_SHEET:'));
  assert.ok(feesJs.includes('saveInstituteBatchesList'));
  const bootThemeJs = fs.readFileSync(path.resolve(process.cwd(), 'public/boot-theme.js'), 'utf8');
  assert.ok(indexHtml.includes('id="rp-boot-splash"') && indexHtml.includes('./boot-theme.js') && bootThemeJs.includes("localStorage.getItem('steno_theme')"));
});
