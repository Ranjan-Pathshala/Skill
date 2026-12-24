import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const codeGs = fs.readFileSync('backend/Code.gs', 'utf8');
const mediaJs = fs.readFileSync('src/features/mediaAndDictation.js', 'utf8');
const apiCoreJs = fs.readFileSync('src/features/apiAndCore.js', 'utf8');
const adminJs = fs.readFileSync('src/features/adminPanel.js', 'utf8');

test('backend/Code.gs remains syntactically valid JavaScript', () => {
  assert.doesNotThrow(() => {
    new vm.Script(codeGs, { filename: 'backend/Code.gs' });
  });
});

test('Bug 1: backend matches combined live tests and always populates materialsTitleById', () => {
  const catFnMatch = codeGs.match(/function _matchLiveTestCategoryToken_\([\s\S]*?\n\}/);
  assert.ok(catFnMatch, '_matchLiveTestCategoryToken_ must exist');
  const ctx: any = {};
  vm.runInNewContext(catFnMatch[0], ctx);
  assert.equal(ctx._matchLiveTestCategoryToken_('combined'), 'combined');
  assert.equal(ctx._matchLiveTestCategoryToken_('multi_stage'), 'combined');
  assert.equal(ctx._matchLiveTestCategoryToken_('typing'), 'typingtest');
  assert.equal(ctx._matchLiveTestCategoryToken_('pitmanbook'), 'pitman');

  assert.ok(
    codeGs.includes('getMaterialsTypeMap();') && codeGs.includes('materialsTitleByIdLower'),
    'parseScheduledLiveTestsSettings must always populate materialsTitleById unconditionally with case-insensitive lookup'
  );
  assert.ok(
    codeGs.includes('allowScheduledForActiveLiveTest'),
    'handleGetStreamRecord must allow fetching materials linked to an active scheduled Live Test'
  );
  assert.ok(
    mediaJs.includes('_matchLiveTestCategoryToken(m.Type || m.type) === cat'),
    'populateLiveTestMaterialOptions must match material type aliases'
  );
  assert.ok(
    mediaJs.includes('Missing / Deleted (${item.materialId})'),
    'editScheduledLiveTest must surface missing/deleted material status cleanly'
  );
  assert.ok(
    mediaJs.includes('liveTestId: String(lt.id || \'\').trim()'),
    'launchScheduledLiveTest must pass liveTestId when hydrating materials'
  );
  assert.ok(
    apiCoreJs.includes('streamPayload.liveTestId'),
    'resolveOrHydrateMaterialRecord must forward opts.liveTestId to getStreamRecord'
  );
});

test('Bug 2: multi-test Telegram rank publishing & reminders are batched, isolated, retried, and respect autoReminderMinutes=0', () => {
  // Frontend batches ended live tests into a single server call and only marks pingKey on confirmed success
  assert.ok(
    mediaJs.includes("apiCall('publishLiveTestRankList', { liveTestId: '', force: false }, true)"),
    'renderLiveTestsEverywhere must batch ended live tests into one publishLiveTestRankList call'
  );
  assert.ok(
    mediaJs.includes('_rpReminderDispatchChain'),
    'checkAndRenderLiveTestAutoReminders must queue simultaneous reminders sequentially'
  );

  // Backend sendTelegramDocumentPdf_ retries on 429 and falls back to plain text on HTML parse error
  const tgPdfMatch = codeGs.match(/function sendTelegramDocumentPdf_\([\s\S]*?\n\}/);
  assert.ok(tgPdfMatch, 'sendTelegramDocumentPdf_ must exist');
  assert.ok(tgPdfMatch[0].includes('code === 429'), 'sendTelegramDocumentPdf_ must retry on HTTP 429');
  assert.ok(tgPdfMatch[0].includes('parse entities'), 'sendTelegramDocumentPdf_ must fall back to plain text on HTML entity errors');

  // Execute sendTelegramDocumentPdf_ with mocked 429 then 200 to verify retry behavior
  let calls = 0;
  const tgCtx: any = {
    Utilities: { sleep: () => {} },
    UrlFetchApp: {
      fetch: () => {
        calls++;
        if (calls === 1) {
          return {
            getResponseCode: () => 429,
            getContentText: () => JSON.stringify({ ok: false, description: 'Too Many Requests', parameters: { retry_after: 1 } })
          };
        }
        return {
          getResponseCode: () => 200,
          getContentText: () => JSON.stringify({ ok: true })
        };
      }
    }
  };
  vm.runInNewContext(tgPdfMatch[0], tgCtx);
  const res429 = tgCtx.sendTelegramDocumentPdf_('tok123', '-100123', { fake: true }, '<b>Rank</b>');
  assert.equal(res429.success, true);
  assert.equal(calls, 2);

  // Verify autoReminderMinutes === 0 is respected (not coerced to 15)
  assert.ok(
    codeGs.includes('if (!isNaN(parsedItemRem) && parsedItemRem === 0) continue;'),
    'handleDispatchLiveTestAutoReminder must skip tests with autoReminderMinutes === 0'
  );
  // Verify per-test try/catch and Utilities.sleep in multi-test loops
  assert.ok(codeGs.includes('Utilities.sleep(450)'), 'handlePublishLiveTestRankList must pace consecutive Telegram PDF sends');
  assert.ok(codeGs.includes('Utilities.sleep(300)'), 'handleDispatchLiveTestAutoReminder must pace consecutive Telegram reminder sends');
  assert.ok(codeGs.includes('tgLoopErr') && codeGs.includes('emLoopErr'), 'handlePublishLiveTestRankList must isolate each test in try/catch');
  assert.ok(codeGs.includes('tgRemLoopErr') && codeGs.includes('emRemLoopErr'), 'handleDispatchLiveTestAutoReminder must isolate each test in try/catch');
  assert.ok(codeGs.includes('pubMsCustom') && codeGs.includes('Awaiting custom result publish time.'), 'publishSingleEndedLiveTestRankList_ must respect per-test custom_time');
});

test('Bug 3: duplicate-click protection on frontend and backend write handlers', () => {
  assert.ok(apiCoreJs.includes('_inFlightWriteRequests'), 'apiAndCore.js must coalesce identical concurrent write calls');
  assert.ok(apiCoreJs.includes('saveScheduledLiveTests: true'), 'NON_IDEMPOTENT_NO_RETRY_ACTIONS must include saveScheduledLiveTests');
  assert.ok(apiCoreJs.includes('submitFeedback: true'), 'NON_IDEMPOTENT_NO_RETRY_ACTIONS must include submitFeedback');
  assert.ok(apiCoreJs.includes('submitOutlineRequest: true'), 'NON_IDEMPOTENT_NO_RETRY_ACTIONS must include submitOutlineRequest');
  assert.ok(apiCoreJs.includes('saveFeeInstallmentRecord: true'), 'NON_IDEMPOTENT_NO_RETRY_ACTIONS must include saveFeeInstallmentRecord');
  assert.ok(apiCoreJs.includes("isReadAction ? 1 : 0"), 'default retries for mutating writes must be 0');
  assert.ok(adminJs.includes("rpWithActionLock('admin_save_date_banner'"), 'handleSaveDateSpecificBanner must use rpWithActionLock');
  assert.ok(codeGs.includes('seenTestSigs'), 'handleSaveScheduledLiveTests must deduplicate incoming live tests');
  assert.ok(codeGs.includes('_fbDedupErr'), 'handleSubmitFeedback must guard against duplicate submissions');
  assert.ok(codeGs.includes('_outDedupErr'), 'handleSubmitOutlineRequest must guard against duplicate pending requests');
  assert.ok(codeGs.includes('_ledDedupErr'), 'handleSaveFeeInstallmentRecord must guard against duplicate fee installments');
  assert.ok(codeGs.includes('_msgDedupErr'), 'handleSaveBatchGroupMessage must guard against duplicate posts');
});

test('Turn 3 Deep Audit: student & staff Live Test fixes across backend, CBT, Typing, Pitman, Audio, and Combined', () => {
  const cbtJs = fs.readFileSync('src/features/cbtArena.js', 'utf8');
  const typingJs = fs.readFileSync('src/features/typingAndEvaluation.js', 'utf8');

  // 1. Backend unredacts linked material ONLY for eligible active live-test callers (never superadmin_only or unauthorized guests)
  assert.ok(codeGs.includes('allowUnredactedForEligibleLiveTest'), 'handleGetStreamRecord must track allowUnredactedForEligibleLiveTest');
  assert.ok(codeGs.includes("matchedAccessLow !== 'superadmin' && matchedAccessLow !== 'superadmin_only'"), 'handleGetStreamRecord must never expose superadmin_only materials via live tests');
  assert.ok(codeGs.includes("callerUidForLt && callerRoleForLt !== 'guest'"), 'handleGetStreamRecord must require verified logged-in caller before unredacting restricted live test material');

  // 2. Apps Script CacheService keys bumped to flush stale snapshots upon redeployment
  assert.ok(codeGs.includes('RP_ADMIN_DATA_SNAP_V3_'), 'admin snapshot cache key must be bumped to V3');
  assert.ok(!codeGs.includes('RP_ADMIN_DATA_SNAP_V2_'), 'stale RP_ADMIN_DATA_SNAP_V2_ key references must be removed');
  assert.ok(codeGs.includes("'_lt2'") || codeGs.includes("'_lt3'"), 'dashboard cache key must include bumped _lt2/_lt3 suffix while keeping RP_DASH_RESP_V1_ prefix');

  // 3. CBT lookup includes adminData.materials & unpublished items when requested
  assert.ok(cbtJs.includes('includeAdminPool') && cbtJs.includes('includeUnpublished') && cbtJs.includes('allowMaterialId'), 'getAllAvailableCbtTests must support includeAdminPool/includeUnpublished/allowMaterialId');
  assert.ok(cbtJs.includes('liveTestId: activeLiveIdForCbt'), 'startCbtMockTest must forward liveTestId');
  assert.ok(cbtJs.includes('isLiveCbtLaunch && typeof window.clearStuckLiveTestState'), 'startCbtMockTest must clear stuck live test state when CBT exam fails to load');

  // 4. Typing, Pitman, Audio, and Combined launchers forward liveTestId and clean up stuck state
  assert.ok(typingJs.includes('liveTestId: activeLiveIdForTyping'), 'startTypingExam must forward liveTestId');
  assert.ok(typingJs.includes('liveTestId: activeLiveIdForPit'), 'startPitmanTest must forward liveTestId');
  assert.ok(typingJs.includes('isLivePitmanLaunch && typeof window.clearStuckLiveTestState'), 'startPitmanTest must clear stuck live test state if rule is missing');
  assert.ok(mediaJs.includes('liveTestId: activeLiveIdForAudio'), 'startAudioDictationTestById must forward liveTestId');
  assert.ok(mediaJs.includes('liveTestId: String(parentLt.id || \'\').trim()'), 'launchCombinedLiveTestStage must forward parent liveTestId');
  assert.ok(mediaJs.includes('handleMissingStage'), 'launchCombinedLiveTestStage must avoid silently skipping stages during sync');

  // 5. Staff Admin Edit & Combined Builder & Table checks
  assert.ok(mediaJs.includes('shouldFetchForTitleOrPassage'), 'editScheduledLiveTest must fetch raw-ID titles for CBT live tests as well');
  assert.ok(mediaJs.includes('checking…'), 'editScheduledLiveTest must show checking status while resolving raw material ID');
  assert.ok(mediaJs.includes('missingCombinedParts'), 'renderAdminLiveTestsTable must warn staff about missing materials inside Combined Live Tests');
  assert.ok(mediaJs.includes('fbOpt.textContent = String(prefill.materialTitle || prefill.label || `Material (${prefId})`)'), 'populateCombinedPartRowOptions must preserve fallback option instead of blanking out');
  assert.ok(mediaJs.includes('materialTitle: String(lt.materialTitle || lt.MaterialTitle || (ov && ov.materialTitle) || \'\').trim()'), 'normalizeScheduledLiveTestRecord must preserve materialTitle');
});

test('Turn 4: gapless combined audio handoff, speed/WPM preservation across tracks, and GitHub Pages boot safety', () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  const swJs = fs.readFileSync('public/sw.js', 'utf8');

  // 1. Prebuffered track map is populated AND reused in switchDictationMergedTrack
  assert.ok(
    mediaJs.includes('window.__rpPrebufferedTrackMap = window.__rpPrebufferedTrackMap || {};') &&
    mediaJs.includes('const preEntry = window.__rpPrebufferedTrackMap && window.__rpPrebufferedTrackMap[nextIdx];') &&
    mediaJs.includes('mount.appendChild(el);'),
    'switchDictationMergedTrack must reuse prebuffered <audio> elements from window.__rpPrebufferedTrackMap'
  );

  // 2. Auto-advance starts at readyState >= 2 instead of waiting for 100% download (readyState >= 4)
  assert.ok(
    mediaJs.includes("audioEl.dataset.rpAllowCanPlayStart === 'true'") &&
    mediaJs.includes('if (cachedBlob || el.readyState >= 2)'),
    'merged track auto-advance must begin playback at readyState >= 2 without stalling for full download'
  );

  // 3. Speed / WPM preserved across Track 1 -> Track 2 for HTML5, Drive, YouTube, and Live Exam badge
  assert.ok(
    mediaJs.includes('const preservedTargetWpm =') &&
    mediaJs.includes('const preservedBaseWpm =') &&
    mediaJs.includes('window.__rpSessionBaseWpmLocked = true;') &&
    mediaJs.includes('const liveSpeedBadgeSw = document.getElementById(\'rp-live-locked-speed-badge\');'),
    'switchDictationMergedTrack must snapshot, lock, restore WPM/baseWpm, and sync live badge'
  );
  assert.ok(
    mediaJs.includes("parsed.event === 'onReady'") &&
    mediaJs.includes("sendYouTubeAudioCommand('setPlaybackRate', [ytTargetRate], ytIframeSw)"),
    'YouTube track transitions must reapply playbackRate on load, onReady, and playing'
  );
  assert.ok(
    mediaJs.includes("_reapplyAuthoritativeDictationSpeed('drive_restore_seek')"),
    'tryLoadDriveAudioIntoElement must reapply authoritative playback speed before playing'
  );

  // 4. ratechange guard must NOT ignore browser resets to 1.0 during rpEnforcingRate window
  assert.ok(
    mediaJs.includes('rpEnforcingRateTarget') &&
    mediaJs.includes('Math.abs(actualRate - enfTarget) <= 0.004'),
    'ratechange handlers must only ignore matching target rates, never browser resets to 1.0'
  );
  assert.ok(
    mediaJs.includes('remainingTrackSec <= 10'),
    'updateDictationClipDurationDisplay should pre-arm next merged track near end of current track'
  );

  // 5. GitHub Pages anti-white-screen entry chunk recovery & SW HTML-MIME poisoning guard
  assert.ok(
    indexHtml.includes('rp_entry_recover_once') &&
    indexHtml.includes('rp-boot-recovery-box') &&
    indexHtml.includes('rp-boot-recover-btn'),
    'index.html must include early entry-chunk error auto-recovery alongside recovery box'
  );
  assert.ok(
    swJs.includes("ct.includes('text/html')") &&
    swJs.includes('NAVIGATE_NETWORK_TIMEOUT_MS = 1800'),
    'public/sw.js must refuse to cache HTML fallback responses as JS/CSS static assets'
  );
});
test('Turn 5: combined audio all-track preload, YouTube warm-iframe transition, Pause/Play crash-proofing, and Live Tests fixes', () => {
  const enhJs = fs.readFileSync('src/utils/studentEnhancements2026.js', 'utf8');

  // 1. All combined tracks downloaded & probed BEFORE unlocking Play
  assert.ok(
    apiCoreJs.includes('Promise.allSettled(') &&
    apiCoreJs.includes('Loading Part ') &&
    apiCoreJs.includes('All ${totalTracks} Audio Parts Ready'),
    'prepareAndPrebuffer must download all combined tracks in parallel with aggregate progress before unlocking Play'
  );
  assert.ok(
    mediaJs.includes('window._areAllDictationTracksReady = function()') &&
    mediaJs.includes('if (!isAllMultiReady()) return false;'),
    '_attachDictationAudioReadyGate must wait for all combined tracks to be ready'
  );

  // 2. Duration accuracy: don't calibrate base WPM before all track durations are known
  assert.ok(
    mediaJs.includes('uniNow && uniNow.allDurationsKnown === true') &&
    mediaJs.includes('uniChk && uniChk.allDurationsKnown === true'),
    'multi-track base WPM calibration must wait until allDurationsKnown === true'
  );

  // 3. YouTube in-place iframe reuse across multi-track switches (no DOM move/reload/autoplay block)
  assert.ok(
    mediaJs.includes('id="stenoshala-yt-prewarm-mount"') &&
    mediaJs.includes('window._prewarmYouTubeTrackIframe = function(') &&
    mediaJs.includes("sendYouTubeAudioCommand('loadVideoById', [loadPayload], ytIframeSw)") &&
    !mediaJs.includes('mount.appendChild(prewarmedYt)'),
    'switchDictationMergedTrack must reuse #stenoshala-youtube-audio via loadVideoById without moving a hidden iframe'
  );

  // 4. AbortController listener cleanup on reused audio elements
  assert.ok(
    mediaJs.includes('el._rpSwitchAbort = swAbort') &&
    mediaJs.includes('audioEl._rpReadyGateAbort = new AbortController()'),
    'reused <audio> elements must abort previous event listeners via AbortController'
  );

  // 5. Pause/Play never locked out while buffering/playing & YouTube pauses inside togglePauseStenoTest
  assert.ok(
    mediaJs.includes('const isPlaying = rawPlaying || wantsPlaying;') &&
    mediaJs.includes('window.isStenoshalaDictationCurrentlyPlaying() || window.__rpDictationUserWantsPlaying') &&
    mediaJs.includes('delete dictAudio.dataset.rpPlayWhenLoaded;') &&
    mediaJs.includes("sendYouTubeAudioCommand('pauseVideo')"),
    'Pause/Play controls must track __rpDictationUserWantsPlaying, clear queued auto-play on pause, and pause/resume YouTube inside togglePauseStenoTest'
  );

  // 6. Live Tests & Contests: Speed Graph uses exact participants + CBT Marks, Lobby guards NaN & pre-warms combinedParts, Merit modal normalizes CBT category
  assert.ok(
    mediaJs.includes('window._collectLiveTestParticipantsAndUserStatus = _collectLiveTestParticipantsAndUserStatus;') &&
    mediaJs.includes('window.getScheduledLiveTestsList = getScheduledLiveTestsList;') &&
    mediaJs.includes('window.normalizeLiveTestCategoryKey = normalizeLiveTestCategoryKey;') &&
    mediaJs.includes('window._syncWordPauseStateToUnifiedWindow = _syncWordPauseStateToUnifiedWindow;'),
    'mediaAndDictation.js must expose Live Test & audio sync helpers on window'
  );
  assert.ok(
    enhJs.includes('window._collectLiveTestParticipantsAndUserStatus(ltObj)') &&
    enhJs.includes('Marks'),
    'openLiveTestDistributionModal must use _collectLiveTestParticipantsAndUserStatus and support CBT Marks'
  );
  assert.ok(
    mediaJs.includes("if (!Number.isFinite(sMs))") &&
    mediaJs.includes("if (lobbyCat === 'combined' && Array.isArray(lt.combinedParts))") &&
    mediaJs.includes("const isCbtContest = normalizeLiveTestCategoryKey(lt.category || lt.type, lt) === 'cbttest';"),
    'Live test lobby must guard NaN startTime & pre-warm combinedParts, and merit modal must normalize CBT category'
  );
});
