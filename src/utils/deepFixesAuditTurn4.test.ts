import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Turn 4 deep bug fixes & website/admin speed optimizations', () => {
  it('adminPanel.js fixes sync pill ID, fast-paint latch, lazy slice preservation, log dedup, batch map merge, render-before-cache, and mat list dedup', () => {
    const adminJs = read('src/features/adminPanel.js');
    const adminHtml = read('src/templates/views/admin.html');

    assert.ok(
      adminHtml.includes('id="admin-live-sync-pill-text"'),
      'admin.html must define admin-live-sync-pill-text'
    );
    assert.ok(
      adminJs.includes("getElementById('admin-live-sync-pill-text')"),
      'setAdminLiveSyncIndicator must update admin-live-sync-pill-text'
    );

    assert.ok(
      adminJs.includes("document.getElementById('admin-main-subtab-bar')) {\n    window._rpAdminFastPaintedOnce = true;") ||
        adminJs.includes("document.getElementById('admin-main-subtab-bar')) {\r\n    window._rpAdminFastPaintedOnce = true;"),
      '_rpAdminFastPaintedOnce must only latch after #admin-main-subtab-bar exists in DOM'
    );

    for (const slice of ['franchiseBranches', 'books', 'bookOrders', 'bookCoupons']) {
      assert.ok(
        adminJs.includes(`prevAdminData.${slice}`) && adminJs.includes(`!Array.isArray(res.${slice})`),
        `loadAdminData must preserve lazy-loaded ${slice} slice during core refresh`
      );
    }

    assert.ok(
      adminJs.includes('const seenLogIds = new Set();'),
      'activity log merge must use O(N+M) Set deduplication'
    );
    assert.ok(
      adminJs.includes('if (u && u._rpNorm === true) return u;'),
      'loadAdminData must skip redundant normalizeUserRecord when _rpNorm is true'
    );

    const rafIdx = adminJs.indexOf('requestAnimationFrame(() => {\n        if (portalState.activeTab !== \'admin\') return;');
    const rafIdxCrlf = adminJs.indexOf('requestAnimationFrame(() => {\r\n        if (portalState.activeTab !== \'admin\') return;');
    const paintPos = rafIdx !== -1 ? rafIdx : rafIdxCrlf;
    const idleCachePos = adminJs.indexOf('const _persistAdminCachesIdle = () => {');
    assert.ok(paintPos > 0 && idleCachePos > paintPos, 'active Admin subtab must paint before idle cache serialization');
    assert.ok(
      adminJs.includes('saveAdminDataToFastCache(portalState.adminData);') &&
        adminJs.indexOf('const _persistAdminCachesIdle = () => {') < adminJs.indexOf('window.requestIdleCallback(_persistAdminCachesIdle'),
      'admin cache persistence must be deferred via requestIdleCallback'
    );

    assert.ok(
      adminJs.includes('const distinctLists = new Set([portalState.adminData?.materials, portalState.materialsData, portalState.globalData?.materials].filter(Array.isArray));'),
      'quickUpdateAdminMaterialDownloadPerm must deduplicate shared material list references'
    );
    assert.ok(
      adminJs.includes('const freshBatchMap = (!isSuperAdminCaller && typeof getUserBatchAssignmentsMap === \'function\')') &&
        adminJs.includes('? { ...(getUserBatchAssignmentsMap() || {}) }'),
      'restricted admin refresh must merge userBatchAssignmentsMap instead of wiping unrelated entries'
    );
  });

  it('backend/Code.gs trims unused preload sheets, reuses USERS rows, and stops leaking AdminPermissions to non-admins', () => {
    const codeGs = read('backend/Code.gs');
    const start = codeGs.indexOf('function handleGetAdminData(payload)');
    assert.ok(start > 0, 'handleGetAdminData must exist in Code.gs');
    const end = codeGs.indexOf('\nfunction ', start + 1);
    const fnBody = codeGs.slice(start, end > start ? end : start + 18000);

    const preloadStart = fnBody.indexOf('preloadCachedSheetsBatch_([');
    const preloadEnd = fnBody.indexOf(']);', preloadStart);
    assert.ok(preloadStart > 0 && preloadEnd > preloadStart, 'preloadCachedSheetsBatch_ call must exist');
    const preloadBlock = fnBody.slice(preloadStart, preloadEnd);

    for (const unused of [
      'FRANCHISE_BRANCHES',
      'BOOKS',
      'BOOK_ORDERS',
      'BOOK_COUPONS',
      'SHORTHAND_PADS',
      'SHORTHAND_ANNOTATIONS',
    ]) {
      assert.ok(
        !preloadBlock.includes(`'${unused}'`),
        `handleGetAdminData preload batch should exclude unused sheet ${unused}`
      );
    }

    assert.ok(
      fnBody.includes('var allUsersForFb = rawUsersRows;'),
      'handleGetAdminData must reuse rawUsersRows instead of rescanning USERS'
    );
    assert.equal(
      (fnBody.match(/getSheetData\('USERS'\)/g) || []).length,
      2,
      'handleGetAdminData must only read USERS for auth check and post-sweep reload (reusing rawUsersRows for feedback)'
    );

    assert.ok(
      fnBody.includes(": (roleVal === 'superadmin'") &&
        fnBody.includes(": (roleVal === 'admin'") &&
        fnBody.includes(": ''));"),
      'safeUser.AdminPermissions must default to empty string for non-admin roles'
    );
  });

  it('src/main.ts avoids eager hidden marquee build for warm users and cuts table-row observer churn', () => {
    const mainTs = read('src/main.ts');
    assert.ok(
      mainTs.includes('const _hasWarmAuthUser = (() => {') &&
        mainTs.includes("if (!_hasWarmAuthUser && typeof (window as unknown as Record<string, unknown>).buildAuthShowcaseMarquee === 'function')"),
      'main.ts must skip building hidden auth marquee when a warm authenticated user exists'
    );
    assert.ok(
      mainTs.includes("if (!inp.classList.contains('rp-date-input-visible')) {"),
      'syncSingleDateInput must guard classList.add to prevent redundant DOM mutations'
    );
    const skipLeafMatch = mainTs.match(/const SKIP_LEAF = new Set\(\[[^\]]+\]\)/);
    const skipDateMatch = mainTs.match(/const SKIP_DATE_LEAF = new Set\(\[[^\]]+\]\)/);
    assert.ok(skipLeafMatch && skipLeafMatch[0].includes("'TBODY'") && skipLeafMatch[0].includes("'THEAD'"));
    assert.ok(skipDateMatch && skipDateMatch[0].includes("'TBODY'") && skipDateMatch[0].includes("'THEAD'"));
  });

  it('server.ts warms Brotli static assets cleanly on boot with no dead compression block', () => {
    const serverTs = read('server.ts');
    assert.ok(
      serverTs.includes('if (!IS_PROD) return;') &&
        serverTs.includes("'Accept-Encoding': 'br'") &&
        serverTs.includes('/assets/${encodeURIComponent(name)}'),
      'server.ts must pre-warm /assets/ bundles with Brotli on production boot'
    );
    assert.ok(
      !serverTs.includes('if (brIdx) {'),
      'server.ts must not contain the dead empty if (brIdx) block'
    );
  });
});
