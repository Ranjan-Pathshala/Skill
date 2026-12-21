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
  assert.ok(codeGs.includes("'_lt2'"), 'dashboard cache key must include _lt2 suffix while keeping RP_DASH_RESP_V1_ prefix');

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

