import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string): string => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

function walkSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSourceFiles(full, out);
    } else if (/\.(js|ts)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('server.ts classifies all client read, pref, and outbound send/dispatch actions without global cache wipes', () => {
  const serverTs = read('server.ts');
  const srcFiles = walkSourceFiles(path.resolve(process.cwd(), 'src'));
  const actions = new Set<string>();
  for (const file of srcFiles) {
    const txt = fs.readFileSync(file, 'utf8');
    for (const m of txt.matchAll(/apiCall\(\s*['"]([a-zA-Z0-9_]+)['"]/g)) {
      actions.add(m[1]);
    }
  }

  const slicePub = serverTs.slice(
    serverTs.indexOf('const GAS_PUBLIC_CACHE_TTL_MS'),
    serverTs.indexOf('const GAS_USER_CACHE_TTL_MS'),
  );
  const sliceUsr = serverTs.slice(
    serverTs.indexOf('const GAS_USER_CACHE_TTL_MS'),
    serverTs.indexOf('const GAS_USER_PRIVATE_MUTATIONS'),
  );
  const slicePriv = serverTs.slice(
    serverTs.indexOf('const GAS_USER_PRIVATE_MUTATIONS'),
    serverTs.indexOf('const GAS_USER_SHARED_MUTATIONS'),
  );
  const sliceShr = serverTs.slice(
    serverTs.indexOf('const GAS_USER_SHARED_MUTATIONS'),
    serverTs.indexOf('const GAS_SESSION_INVALIDATING_MUTATIONS'),
  );
  const sliceRo = serverTs.slice(
    serverTs.indexOf('const isReadOnlyNonCached'),
    serverTs.indexOf('if (isReadOnlyNonCached)'),
  );

  const classified = new Set<string>();
  for (const s of [slicePub, sliceUsr]) {
    for (const m of s.matchAll(/^\s+([a-zA-Z0-9_]+):/gm)) classified.add(m[1]);
  }
  for (const s of [slicePriv, sliceShr, sliceRo]) {
    for (const m of s.matchAll(/['"]([a-zA-Z0-9_]+)['"]/g)) classified.add(m[1]);
  }

  const unclassified = [...actions].filter((a) => !classified.has(a));
  const accidentalReadOrPrefGlobal = unclassified.filter((a) => /^get[A-Z]|^fetch[A-Z]|^list[A-Z]|Prefs$/.test(a));
  const accidentalSendGlobal = unclassified.filter((a) => /^send[A-Z]|^dispatch[A-Z]|^test[A-Z]/.test(a));

  assert.deepEqual(accidentalReadOrPrefGlobal, [], `Read/pref actions must not fall into global cache wipe: ${accidentalReadOrPrefGlobal.join(', ')}`);
  assert.deepEqual(accidentalSendGlobal, [], `Send/dispatch/test actions must not fall into global cache wipe: ${accidentalSendGlobal.join(', ')}`);

  assert.ok(slicePub.includes('getBookBundleEmiConfig'), 'getBookBundleEmiConfig must be public cached');
  assert.ok(sliceUsr.includes('getAdminSuitePrefs'), 'getAdminSuitePrefs must be user cached');
  assert.ok(sliceUsr.includes('getStaffSecuritySettings'), 'getStaffSecuritySettings must be user cached');
  assert.ok(sliceUsr.includes('getStudentFxPrefs'), 'getStudentFxPrefs must be user cached');
  assert.ok(slicePriv.includes("'saveAdminSuitePrefs'"), 'saveAdminSuitePrefs must be user-private mutation');
  assert.ok(slicePriv.includes("'saveStudentFxPrefs'"), 'saveStudentFxPrefs must be user-private mutation');
  assert.ok(sliceShr.includes("'dispatchLiveTestAutoReminder'"), 'dispatchLiveTestAutoReminder must be shared mutation');
});

test('server.ts scopes session cache eviction to affected user and only invalidates on successful mutations', () => {
  const serverTs = read('server.ts');

  assert.ok(serverTs.includes('const GAS_SESSION_INVALIDATING_MUTATIONS = new Set<string>('));
  assert.ok(serverTs.includes("const cleanUid = String(userIdHint || '').toLowerCase().trim();"));
  assert.ok(serverTs.includes('const uidPrefix = `${cleanUid}::`;'));
  assert.ok(serverTs.includes('if (mutationSucceeded) {'));
  assert.ok(serverTs.includes('expiresAt: Date.now() + 45000'));
  assert.ok(serverTs.includes('}, 150);\n    if (typeof bootWarmTimer.unref'));
});

test('client avoids tab reloads on switch-back, deduplicates focus/visibility checks, and preserves credentials', () => {
  const apiCore = read('src/features/apiAndCore.js');
  const enh = read('src/utils/studentPortalEnhancements.js');
  const authNav = read('src/features/authAndNavigation.js');
  const dash = read('src/features/dashboardAndProfile.js');
  const admin = read('src/features/adminPanel.js');
  const media = read('src/features/mediaAndDictation.js');
  const weakVault = read('src/features/weakVaultAndPlanner.js');

  // No forced reload for authenticated active users on background SW update
  assert.ok(apiCore.includes('if (portalState.currentUser && portalState.currentUser.userId) {\n          window.__rpPendingSwUpdateReload = true;'));
  // Cooldowns & deduplicated visibilitychange + focus handlers
  assert.ok(apiCore.includes('(nowMs - _lastRemoteSessionVerifyAtMs) < 60000'));
  assert.ok(apiCore.includes('_tabLastHiddenAtMs') && apiCore.includes('_tabLastVisibleAtMs'));
  assert.ok(apiCore.includes('hiddenDurationMs >= 30000'));
  assert.ok(!apiCore.includes("'Server waking up. Tap Retry to refresh.'"));
  assert.ok(!enh.includes('Server is waking up'));
  assert.ok(enh.includes("key === 'login' ? 20000 : 12000"));

  // Login keeps admin GAS prewarm deferred past getDashboardData & coalesces material loads
  assert.ok(authNav.includes('}, 1800);'));
  assert.ok(dash.includes('new Promise((resolve) => setTimeout(resolve, 2500))'));

  // Admin cooldowns & cookie-session / 403 handling
  assert.ok(admin.includes('_lastAutomationStatusFetchAtMs'));
  assert.ok(admin.includes('(!u.sessionToken && !u._cookieSession)'));
  assert.ok(admin.includes("badge.textContent = 'Admin Only';"));

  // Same-origin credentials on authenticated API fetches + cached weekly trend
  assert.ok(media.includes("fetch('/api/live-test-reminders', {\n                method: 'POST',\n                credentials: 'same-origin',"));
  assert.ok(media.includes('(now - _shorthandPadsLastLoadedAt) < 60000'));
  assert.ok(weakVault.includes("fetch('/api/weekly-error-trend', {\n                    method: 'POST',\n                    credentials: 'same-origin',"));
  assert.ok(!weakVault.includes('includeOverall=true&refresh=1'));
  assert.ok(weakVault.includes("fetch(`/api/weekly-error-trend?userId=${encodeURIComponent(uid)}&includeOverall=true`, {\n                method: 'GET',\n                credentials: 'same-origin',"));
});

test('non-active portal tabs and admin subtabs preload silently in background with guards and cache reuse', () => {
  const apiCore = read('src/features/apiAndCore.js');
  const bookStore = read('src/features/bookStore.js');
  const dash = read('src/features/dashboardAndProfile.js');
  const admin = read('src/features/adminPanel.js');
  const hooks = read('src/features/registerHooks.js');

  // Main post-sync background preloader
  assert.ok(apiCore.includes('try { scheduleOtherTabsBackgroundPreload(); } catch (_e4) {}'));
  assert.ok(apiCore.includes('function scheduleOtherTabsBackgroundPreload()'));
  assert.ok(apiCore.includes("uid.toUpperCase() === 'GUEST'"));
  assert.ok(apiCore.includes("if (conn?.saveData || eff === 'slow-2g' || eff === '2g') return;"));
  assert.ok(apiCore.includes('window._rpTabsPreloadedKey === scopeKey'));
  assert.ok(apiCore.includes('window.preloadBookStoreDataIdle()'));
  assert.ok(apiCore.includes('window.preloadSupportAndFeedbackDataIdle()'));
  assert.ok(apiCore.includes("window.loadShorthandPadsFromServer('batchhub', false)"));
  assert.ok(apiCore.includes("apiCall('getLiveClasses', {}, true)"));
  assert.ok(apiCore.includes('window.fetchWeeklyErrorTrendFromBackendOnce()'));
  assert.ok(apiCore.includes('!window._rpAdminDataLoadedOnce && !window._isLoadingAdminData'));

  // Student & Admin Book Store preloaders + 60s freshness guard
  assert.ok(bookStore.includes('export async function preloadBookStoreDataIdle()'));
  assert.ok(bookStore.includes('window.preloadBookStoreDataIdle = preloadBookStoreDataIdle;'));
  assert.ok(bookStore.includes('export async function preloadAdminBooksDataIdle()'));
  assert.ok(bookStore.includes('window.preloadAdminBooksDataIdle = preloadAdminBooksDataIdle;'));
  assert.ok(bookStore.includes('const adminBooksFresh = !silentBackground && _adminBooksLastFetchedAt > 0 && (Date.now() - _adminBooksLastFetchedAt) < 60000;'));

  // Per-type SWR persistence from snapshot + Support/Feedback preloader
  assert.ok(dash.includes('if (typed.length > 0) _writeMatSwrCache(t, typed, subs);'));
  assert.ok(dash.includes('export async function preloadSupportAndFeedbackDataIdle()'));
  assert.ok(dash.includes('window.preloadSupportAndFeedbackDataIdle = preloadSupportAndFeedbackDataIdle;'));

  // Admin subtab background preloader + Word Outlines cache reuse
  assert.ok(admin.includes('try { scheduleAdminSubtabsBackgroundPreload(); } catch (_apErr) {}'));
  assert.ok(admin.includes('function scheduleAdminSubtabsBackgroundPreload()'));
  assert.ok(admin.includes('window.preloadAdminBooksDataIdle()'));
  assert.ok(admin.includes("loadShorthandPadsFromServer('admin', false)"));
  assert.ok(admin.includes('loadAdminSystemAutomationStatus(true)'));
  assert.ok(admin.includes("apiCall('getWordOutlineRequests', {}, true)"));
  assert.ok(admin.includes('_adminOutlineRequestsLastFetchedAt > 0 && (Date.now() - _adminOutlineRequestsLastFetchedAt) < 60000'));
  assert.ok(hooks.includes('setTimeout(() => window.renderAdminOutlineRepliesDesk(false), 30);'));
});

test('blank-section and cookie-session rendering regressions are prevented across tabs and admin', () => {
  const apiCore = read('src/features/apiAndCore.js');
  const dash = read('src/features/dashboardAndProfile.js');
  const admin = read('src/features/adminPanel.js');
  const weakVault = read('src/features/weakVaultAndPlanner.js');
  const media = read('src/features/mediaAndDictation.js');
  const typing = read('src/features/typingAndEvaluation.js');

  // HttpOnly cookie-session users can sync/fetch weekly trend & send proctoring heartbeats
  assert.ok(weakVault.includes('const hasCookieSession = Boolean(cu._cookieSession);'));
  assert.ok(weakVault.includes("if (!uid || (!sessionToken && !hasCookieSession) || uid.toUpperCase() === 'GUEST') return;"));
  assert.ok(weakVault.includes("...(sessionToken ? { 'x-rp-session-token': sessionToken } : {})"));
  assert.ok(media.includes("if (!u || !u.userId || u.userId === 'GUEST' || (!u.sessionToken && !u._cookieSession) || !lt) return;"));
  assert.ok(media.includes("...(u.sessionToken ? { 'x-rp-session-token': String(u.sessionToken) } : {})"));

  // Empty snapshots never mark all material tabs loaded; words refresh imports helpers; liveClasses re-renders card
  assert.ok(apiCore.includes('if (Array.isArray(dashRes.materials) && dashRes.materials.length > 0 && typeof window.markAllMaterialTabsLoadedFromSnapshot === \'function\')'));
  assert.ok(apiCore.includes("import { buildAlphabetBar, initTypingTestWizard, mergeHistoryTranscriptsPreservingCache, populateWordsCategoryDropdown, renderMaterialsList, renderPitmanList, renderTestHistoryTable, renderWords } from './typingAndEvaluation.js';"));
  assert.ok(apiCore.includes('window.renderDashboardLiveClassesCard(false);'));

  // Typing wizard hydrates evaluation rules once when none exist
  assert.ok(typing.includes('window.ensureEvaluationRulesHydrated(\'\')'));
  assert.ok(typing.includes('window._rpTypingRulesHydratedOnce'));

  // Announcements empty state, loadMaterials stale-DOM re-render, and subtab/Pitman type matching + category merging
  assert.ok(dash.includes("if (window.isPortalDataLoading && rawItems.length === 0) {"));
  assert.ok(dash.includes("'No announcements posted yet.'"));
  assert.ok(dash.includes('const domHasRenderedContent = domHasRealCards || (existingForType.length === 0 && domHasEmptyState);'));
  assert.ok(dash.includes('sigChanged || (existingForType.length > 0 && !domHasRealCards)'));
  assert.ok(dash.includes("return isMaterialTypeMatch(m.Type || m.type, normType);"));
  assert.ok(dash.includes("isMaterialTypeMatch(m.Type || m.type, 'pitman')"));
  assert.ok(dash.includes('Object.keys(countBySub).forEach(low => {\n        if (!seenLower.has(low) && countBySub[low] > 0) {'));

  // Admin panel empty snapshot guard, outline-replies renderer branch, subtabs fallback, cached automation badges
  assert.ok(admin.includes('if (Array.isArray(res.materials) && res.materials.length > 0 && typeof window.markAllMaterialTabsLoadedFromSnapshot === \'function\')'));
  assert.ok(admin.includes("if (subTab === 'outline-replies' && typeof window.renderAdminOutlineRepliesDesk === 'function') {"));
  assert.ok(admin.includes('const allSubtabs = adminSubtabs.length > 0 ? adminSubtabs : fallbackSubtabs;'));
  assert.ok(admin.includes('let _cachedSystemAutomationMap = null;'));
  assert.ok(admin.includes('if (_cachedSystemAutomationMap) {\n      renderAdminAutomationBadges(_cachedSystemAutomationMap);\n    }'));
});
