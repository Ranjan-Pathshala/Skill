import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  resolveLiveTestCardButtonState,
  shouldShowCatalogLoadingState,
} from './loadingStability.ts';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('shouldShowCatalogLoadingState shows loading on first login before tab data arrives', () => {
  // First login, user signed in, tab not loaded yet, no active filter
  assert.equal(
    shouldShowCatalogLoadingState({
      itemCount: 0,
      isPortalDataLoading: false,
      isTypeInFlight: false,
      isTypeLoaded: false,
      hasUser: true,
      isOfflineOrFailed: false,
      hasActiveFilter: false,
    }),
    true
  );

  // In-flight request always shows loading even with filter
  assert.equal(
    shouldShowCatalogLoadingState({
      itemCount: 0,
      isPortalDataLoading: false,
      isTypeInFlight: true,
      isTypeLoaded: false,
      hasUser: true,
      isOfflineOrFailed: false,
      hasActiveFilter: true,
    }),
    true
  );

  // Once loaded with 0 matching items, shows empty state (NOT loading)
  assert.equal(
    shouldShowCatalogLoadingState({
      itemCount: 0,
      isPortalDataLoading: false,
      isTypeInFlight: false,
      isTypeLoaded: true,
      hasUser: true,
      isOfflineOrFailed: false,
      hasActiveFilter: false,
    }),
    false
  );

  // Offline / failed request shows retry/empty state instead of endless spinner
  assert.equal(
    shouldShowCatalogLoadingState({
      itemCount: 0,
      isPortalDataLoading: true,
      isTypeInFlight: true,
      isTypeLoaded: false,
      hasUser: true,
      isOfflineOrFailed: true,
      hasActiveFilter: false,
    }),
    false
  );

  // Items present never shows loading state
  assert.equal(
    shouldShowCatalogLoadingState({
      itemCount: 3,
      isPortalDataLoading: true,
      isTypeInFlight: true,
      isTypeLoaded: false,
      hasUser: true,
    }),
    false
  );
});

test('resolveLiveTestCardButtonState distinguishes ready, loading, and unavailable honestly', () => {
  assert.equal(
    resolveLiveTestCardButtonState({
      category: 'audio',
      hasCustomPassage: true,
      isMaterialReady: false,
    }),
    'ready'
  );

  assert.equal(
    resolveLiveTestCardButtonState({
      category: 'audio',
      isMaterialReady: true,
      isPortalDataLoading: false,
      wordCount: 400,
      strokeCount: 2000,
    }),
    'ready'
  );

  assert.equal(
    resolveLiveTestCardButtonState({
      category: 'audio',
      isMaterialReady: false,
      isPortalDataLoading: true,
      hasMaterialLink: true,
    }),
    'loading'
  );

  assert.equal(
    resolveLiveTestCardButtonState({
      category: 'audio',
      isMaterialReady: false,
      isPortalDataLoading: false,
      isPrewarmFailed: true,
      hasMaterialLink: true,
    }),
    'unavailable'
  );

  assert.equal(
    resolveLiveTestCardButtonState({
      category: 'typingtest',
      isMaterialReady: false,
      isPortalDataLoading: false,
      hasMaterialLink: true,
      isTypeLoaded: true,
    }),
    'unavailable'
  );
});

test('Shorthand notebook review accepts reviewerRemarks, saves it, and emails the student', () => {
  const gs = read('backend/Code.gs');
  const startIdx = gs.indexOf('function handleReviewShorthandPad(payload)');
  assert.ok(startIdx > -1, 'handleReviewShorthandPad must exist');
  const block = gs.slice(startIdx, startIdx + 5500);
  assert.ok(block.includes('payload.reviewerRemarks'), 'Backend must read payload.reviewerRemarks');
  assert.ok(block.includes('payload.reviewRemarks'), 'Backend must keep legacy payload.reviewRemarks fallback');
  assert.ok(block.includes('sendPortalEmailNotification('), 'Backend must email student on review');
  assert.ok(block.includes('_escapeDailyReportHtml_'), 'Backend email HTML must escape untrusted text');
  assert.ok(!block.includes('escapeHtmlServer'), 'Must not call undefined escapeHtmlServer');

  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('reviewerRemarks: nextRemarks'), 'Frontend must send reviewerRemarks');
  assert.ok(mediaJs.includes('reviewRemarks: nextRemarks'), 'Frontend must also send reviewRemarks alias');
  assert.ok(mediaJs.includes('_shorthandPadsInFlight'), 'loadShorthandPadsFromServer must dedupe concurrent loads');
});

test('Audio dictation never leaves rpClipSeekMuted stuck muted across replay, play, track switch, or cloud init', () => {
  const mediaJs = read('src/features/mediaAndDictation.js');
  assert.ok(mediaJs.includes('audioEl._rpScheduleSafeUnmute = scheduleSafeUnmute'), 'Must expose safe unmute scheduler');
  assert.ok(
    mediaJs.includes("if (audioEl.dataset.rpSeekMuted === 'true' || audioEl.dataset.rpClipSeekMuted === 'true')"),
    'timeupdate must check both rpSeekMuted and rpClipSeekMuted'
  );
  const muteMatches = mediaJs.match(/dataset\.rpClipSeekMuted\s*=\s*'true'/g) || [];
  const safeMatches = mediaJs.match(/_rpScheduleSafeUnmute\(/g) || [];
  assert.ok(muteMatches.length >= 4, 'Expected all clip seek-mute call sites');
  assert.ok(safeMatches.length >= 4, 'Every clip seek-mute call site must schedule a safe unmute fallback');
  assert.ok(
    mediaJs.includes("_reapplyAuthoritativeDictationSpeed('canplaythrough_play')"),
    'canplaythrough auto-play must reapply authoritative speed'
  );
});

test('Catalog tabs check isMaterialTypeLoading, prefetch all tabs concurrently, and CBT/Batch/Mistake Bank optimizations exist', () => {
  const dashJs = read('src/features/dashboardAndProfile.js');
  assert.ok(dashJs.includes('window.isMaterialTypeLoading = isMaterialTypeLoading'));
  assert.ok(dashJs.includes("['audio', 'pitman', 'typingtest', 'cbttest', 'word', 'pdf', 'videocourse', 'learningtyping']"));

  const typJs = read('src/features/typingAndEvaluation.js');
  assert.ok(typJs.includes("window.isMaterialTypeLoading('pitman'"));
  assert.ok(typJs.includes("window.isMaterialTypeLoading('word'"));
  assert.ok(typJs.includes('window.isMaterialTypeLoading(normalizedTargetType'));

  const cbtJs = read('src/features/cbtArena.js');
  assert.ok(cbtJs.includes('await Promise.all(parallelTasks)'), 'CBT start must parallelize hydrate + rules fetch');
  assert.ok(cbtJs.includes('const canUseMediaProxy = !isKnownStaticHost()'), 'CBT remote fetch must skip /api/media-proxy on static hosts');

  const adminJs = read('src/features/adminPanel.js');
  assert.ok(adminJs.includes('const historyByUidMap = new Map()'), 'Batch Monitor must index history by UserID');
  assert.ok(adminJs.includes('const nudgedTodayUidSet = new Set()'), 'Batch Monitor must index auto-nudges with a Set');

  const weakJs = read('src/features/weakVaultAndPlanner.js');
  assert.ok(weakJs.includes('const histEdgeKey = (arr) =>'), 'Mistake Bank backfill must use edge-aware signature');

  const commJs = read('src/features/communityAndAnalytics.js');
  assert.ok(commJs.includes('[...primaryPool, ...globalPool]'), 'Word outline lookup must search both material pools');
});
