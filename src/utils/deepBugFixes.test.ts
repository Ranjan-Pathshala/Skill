import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const ROOT = process.cwd();

describe('Deep Bug Fixes Regression Suite', () => {
  it('fixes admin material upload ReferenceError (calls saveAdminDataToFastCache, never undefined saveAdminFastCache)', () => {
    const adminSrc = fs.readFileSync(path.join(ROOT, 'src/features/adminPanel.js'), 'utf8');
    assert.equal(/\bsaveAdminFastCache\s*\(/.test(adminSrc), false, 'saveAdminFastCache() does not exist and must not be called');
    assert.ok(adminSrc.includes('function saveAdminDataToFastCache('), 'saveAdminDataToFastCache must be defined');
    assert.ok(adminSrc.includes('saveAdminDataToFastCache(portalState.adminData)'), 'material upload must persist via saveAdminDataToFastCache(portalState.adminData)');
  });

  it('guards typing and CBT crash-recovery localStorage JSON.parse blocks individually', () => {
    const commSrc = fs.readFileSync(path.join(ROOT, 'src/features/communityAndAnalytics.js'), 'utf8');
    const bannerIdx = commSrc.indexOf('export function renderExamCrashRecoveryBannerIfPresent');
    assert.ok(bannerIdx > 0);
    const bannerBody = commSrc.slice(bannerIdx, bannerIdx + 1800);
    assert.ok(bannerBody.includes('catch (_tErr)'), 'Typing autosave parse must be isolated');
    assert.ok(bannerBody.includes('catch (_cErr)'), 'CBT autosave parse must be isolated');
  });

  it('bounds rpAudioCacheManager Blob URLs with LRU eviction and URL.revokeObjectURL cleanup', () => {
    const coreSrc = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
    const mgrIdx = coreSrc.indexOf('window.rpAudioCacheManager =');
    assert.ok(mgrIdx > 0);
    const mgrSlice = coreSrc.slice(mgrIdx, mgrIdx + 2800);
    assert.ok(mgrSlice.includes('MAX_BLOB_URLS'), 'rpAudioCacheManager must cap active Blob URLs');
    assert.ok(mgrSlice.includes('URL.revokeObjectURL'), 'rpAudioCacheManager must revoke evicted Blob URLs');
    assert.ok(mgrSlice.includes('clearBlobUrls'), 'rpAudioCacheManager must expose clearBlobUrls cleanup');
  });

  it('revokes active PDF/image Blob URLs before replacing and when aborting/closing reader modal', () => {
    const mediaSrc = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
    assert.ok(mediaSrc.includes('function _revokeActivePdfBlobUrl()'));
    assert.ok(mediaSrc.includes('function _replaceActivePdfBlobUrl(blob)'));
    assert.equal(
      /window\.__rpActivePdfBlobUrl\s*=\s*URL\.createObjectURL\(/.test(
        mediaSrc.replace(/function _replaceActivePdfBlobUrl[\s\S]*?\n\s*\}/, '')
      ),
      false,
      'All __rpActivePdfBlobUrl assignments outside _replaceActivePdfBlobUrl must go through _replaceActivePdfBlobUrl'
    );
  });

  it('removes dead /api/download shortcut and cleans stale function call arities', () => {
    const authSrc = fs.readFileSync(path.join(ROOT, 'src/features/authAndNavigation.js'), 'utf8');
    const bookSrc = fs.readFileSync(path.join(ROOT, 'src/features/bookStore.js'), 'utf8');
    const feesSrc = fs.readFileSync(path.join(ROOT, 'src/features/feesAndBilling.js'), 'utf8');
    const typingSrc = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');

    assert.equal(authSrc.includes('/api/download/indexa'), false, 'dead /api/download route listener must be removed');
    assert.equal(bookSrc.includes('rpSanitizeUrl(qrSrc, {'), false, 'rpSanitizeUrl takes 1 argument');
    assert.equal(feesSrc.includes('renderIncludedBooksBadgesHtml(pendingIncludedBooks, cfg)'), false, 'renderIncludedBooksBadgesHtml takes 1 argument');
    assert.equal(typingSrc.includes('toggleMobileExamFocusMode(false)'), false, 'toggleMobileExamFocusMode takes 0 arguments');
  });

  it('coordinates server disk-tee backpressure, inflight coalescing guards, shared profile cache invalidation, and session cookie re-sync', () => {
    const srvSrc = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
    assert.ok(srvSrc.includes('waitingDiskDrain'), 'disk tee write must respect stream backpressure');
    assert.ok(srvSrc.includes('GAS_PROXY_INFLIGHT.get(cacheInfo.cacheKey) === upstreamPromise'), 'GAS_PROXY_INFLIGHT delete must verify promise ownership');
    assert.ok(srvSrc.includes('if (!getPortalSessionTokenCookie(req).valid)'), 'cached responses must re-sync missing session token cookie');

    const sharedMatch = srvSrc.match(/const GAS_USER_SHARED_MUTATIONS = new Set<string>\(\[([\s\S]*?)\]\);/);
    assert.ok(sharedMatch, 'GAS_USER_SHARED_MUTATIONS must exist');
    for (const act of ['updateProfile', 'saveParentDetails', 'verifyMobileOtp', 'updateOwnContactBeforeVerify']) {
      assert.ok(sharedMatch[1].includes(`'${act}'`), `${act} must invalidate shared admin views`);
    }
  });

  it('keeps backend/Code.gs RBAC clean and free of getBookOrders admin-map contradiction and zero-arg dispatch mismatches', () => {
    const gsSrc = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
    const adminMapMatch = gsSrc.match(/var ADMIN_ONLY_ACTIONS = \{([\s\S]*?)\};/);
    assert.ok(adminMapMatch, 'ADMIN_ONLY_ACTIONS must exist');
    assert.equal(adminMapMatch[1].includes("'getBookOrders'"), false, 'getBookOrders must not be duplicated in ADMIN_ONLY_ACTIONS');
    assert.ok(gsSrc.includes('handleGetFeeInstallmentLedger(payload)'));
    assert.ok(gsSrc.includes('handleGetGranularAuditDiffs(payload)'));
    assert.equal(gsSrc.includes('handleGetFranchiseBranches()'), false);
    assert.ok(gsSrc.includes('handleGetFeeConfig()'));
  });
});
