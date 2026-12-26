import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('index.html is lean, has zero inline style/script monoliths, and no capture artifacts', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const lineCount = html.split(/\r?\n/).length;
  assert.ok(lineCount < 80, `Expected lean index.html (<80 lines), got ${lineCount}`);
  assert.ok(!html.includes('<style'), 'index.html must not contain inline <style> blocks');
  assert.ok(!html.includes('_aistudio-iframe.js'), 'index.html must not contain capture artifacts');
  assert.ok(html.includes('/src/main.ts'), 'index.html must load modular /src/main.ts');
});

test('all 7 modular CSS stylesheets exist and are imported by src/styles/index.css', () => {
  const expected = [
    'tokens.css',
    'layout.css',
    'components.css',
    'views.css',
    'exams.css',
    'admin.css',
    'theme-polish.css',
  ];
  const barrel = fs.readFileSync(path.join(ROOT, 'src/styles/index.css'), 'utf8');
  for (const file of expected) {
    const full = path.join(ROOT, 'src/styles', file);
    assert.ok(fs.existsSync(full), `Missing stylesheet ${file}`);
    assert.ok(fs.statSync(full).size > 200, `Stylesheet ${file} is unexpectedly empty`);
    assert.ok(barrel.includes(`./${file}`), `src/styles/index.css missing @import "./${file}"`);
  }
});

test('all 19 HTML views and both modal suites are extracted into src/templates/', () => {
  const viewFiles = fs.readdirSync(path.join(ROOT, 'src/templates/views')).filter((f) => f.endsWith('.html'));
  assert.equal(viewFiles.length, 19, `Expected 19 modular HTML views, found ${viewFiles.length}`);
  assert.ok(!fs.existsSync(path.join(ROOT, 'src/templates/views/buy-plans.html')), 'Dead buy-plans.html must remain deleted');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/templates/shell.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'src/templates/modals/core-modals.html')));
  assert.ok(fs.existsSync(path.join(ROOT, 'src/templates/modals/enterprise-modals.html')));
});

test('all 12 ES feature modules have zero duplicate exports and zero monkey-patch chains', () => {
  const featureDir = path.join(ROOT, 'src/features');
  const files = fs
    .readdirSync(featureDir)
    .filter((f) => f.endsWith('.js') && f !== 'registerHooks.js');
  assert.equal(files.length, 12, `Expected 12 domain feature modules, found ${files.length}`);

  const exportedFnOwners = new Map<string, string>();
  const duplicates: string[] = [];
  const monkeyPatches: string[] = [];

  for (const f of files) {
    const code = fs.readFileSync(path.join(featureDir, f), 'utf8');
    // Check exported function declarations
    const fnRe = /^export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/gm;
    let m: RegExpExecArray | null;
    while ((m = fnRe.exec(code)) !== null) {
      const name = m[1];
      if (exportedFnOwners.has(name)) {
        duplicates.push(`${name} (${exportedFnOwners.get(name)} & ${f})`);
      } else {
        exportedFnOwners.set(name, f);
      }
    }
    // Check no legacy `const origX = window.X` or `if (typeof origX === 'function')` monkey-patching remains
    const origRe = /\b(?:const\s+(?:orig|_orig)[A-Z][A-Za-z0-9_$]*\s*=\s*window\.[A-Za-z0-9_$]+|if\s*\(\s*typeof\s+orig[A-Z][A-Za-z0-9_$]*\s*===\s*['"]function['"])/g;
    while ((m = origRe.exec(code)) !== null) {
      monkeyPatches.push(`${f}: ${m[0]}`);
    }
  }

  assert.ok(exportedFnOwners.has('showToast'), 'apiAndCore.js must export authoritative showToast');
  assert.deepEqual(duplicates, [], `Duplicate exported functions found: ${duplicates.join(', ')}`);
  assert.deepEqual(monkeyPatches, [], `Legacy monkey-patch overrides remain: ${monkeyPatches.join(', ')}`);
});

test('every inline HTML event handler in templates resolves to an exported or window-bound function', () => {
  const availableFns = new Set<string>([
    'resolveStandaloneBackendUrl',
    'escapeHtml',
    'rpSanitizeUrl',
    'getLocalDateString',
    'formatLocalDate',
  ]);

  const featureDir = path.join(ROOT, 'src/features');
  for (const f of fs.readdirSync(featureDir).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(featureDir, f), 'utf8');
    for (const m of code.matchAll(/^export\s+(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/gm)) {
      availableFns.add(m[1]);
    }
    for (const m of code.matchAll(/\bwindow\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)) {
      availableFns.add(m[1]);
    }
  }

  const templateFiles = [
    path.join(ROOT, 'src/templates/shell.html'),
    path.join(ROOT, 'src/templates/modals/core-modals.html'),
    path.join(ROOT, 'src/templates/modals/enterprise-modals.html'),
    ...fs
      .readdirSync(path.join(ROOT, 'src/templates/views'))
      .filter((x) => x.endsWith('.html'))
      .map((x) => path.join(ROOT, 'src/templates/views', x)),
  ];

  const builtins = new Set([
    'if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'new', 'this', 'event',
    'document', 'window', 'console', 'Math', 'Date', 'JSON', 'Array', 'Object', 'String',
    'Number', 'Boolean', 'parseInt', 'parseFloat', 'setTimeout', 'clearTimeout',
    'encodeURIComponent', 'decodeURIComponent', 'stopPropagation', 'preventDefault',
    'getElementById', 'querySelector', 'querySelectorAll', 'closest', 'classList',
    'remove', 'add', 'toggle', 'focus', 'blur', 'click', 'reset', 'scrollIntoView',
    'replace', 'trim', 'toLowerCase', 'toUpperCase', 'split', 'join', 'slice', 'includes',
    'test', 'match', 'exec', 'push', 'pop', 'filter', 'map', 'forEach', 'find', 'some',
    'every', 'toString', 'valueOf', 'setAttribute', 'getAttribute', 'removeAttribute',
    'open', 'close', 'print', 'reload', 'back', 'forward', 'scrollTo', 'scrollBy', 'play', 'pause',
  ]);

  const missing = new Set<string>();
  const attrRe = /\bon(?:click|change|input|submit|keydown|keyup|focus|blur|mousedown|mouseup|dblclick)\s*=\s*"([^"]+)"/gi;

  for (const tf of templateFiles) {
    const html = fs.readFileSync(tf, 'utf8');
    let m: RegExpExecArray | null;
    while ((m = attrRe.exec(html)) !== null) {
      const expr = m[1];
      // Match top-level calls (not preceded by a dot unless preceded by window.)
      const fnRe = /(?:window\.)?(?<!\.)\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g;
      let fm: RegExpExecArray | null;
      while ((fm = fnRe.exec(expr)) !== null) {
        const name = fm[1];
        if (!builtins.has(name) && !availableFns.has(name)) {
          missing.add(name);
        }
      }
    }
  }

  assert.deepEqual(
    [...missing].sort(),
    [],
    `Unbound inline HTML handler functions: ${[...missing].sort().join(', ')}`,
  );
});

test('Turn 2 invariants: Help Desk has no search input, Dark Mode button lives in menu (not header), and zero default CBT rules exist', () => {
  const feedbackHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/feedback.html'), 'utf8');
  assert.ok(!feedbackHtml.includes('help-contacts-search-input'), 'Help Desk & Contact must not include a search input');

  const shellHtml = fs.readFileSync(path.join(ROOT, 'src/templates/shell.html'), 'utf8');
  const [headerPart, navPart = ''] = shellHtml.split('id="main-nav-tabs"');
  assert.ok(!headerPart.includes('header-public-theme-btn'), 'Header must not contain the standalone public theme toggle');
  assert.ok(navPart.includes('menu-theme-toggle-btn'), 'Workspace menu (#main-nav-tabs) must contain the Dark Mode toggle');

  const cbtHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/cbttest.html'), 'utf8');
  assert.ok(!cbtHtml.includes('+1.00 Marks'), 'CBT view must not display hardcoded +1.00 Marks default rule');
  assert.ok(!cbtHtml.includes('-0.25 Negative'), 'CBT view must not display hardcoded -0.25 Negative default rule');

  const cbtJs = fs.readFileSync(path.join(ROOT, 'src/features/cbtArena.js'), 'utf8');
  assert.ok(!cbtJs.includes(': 1.0;'), 'cbtArena.js must not fall back to default +1.0 positiveMarks');
  assert.ok(!cbtJs.includes(': 0.25;'), 'cbtArena.js must not fall back to default -0.25 negativeMarks');
  assert.ok(!cbtJs.includes('parseFloat(maxMarks) * 0.4'), 'cbtArena.js must not fall back to 40% passing marks');

  const dashJs = fs.readFileSync(path.join(ROOT, 'src/features/dashboardAndProfile.js'), 'utf8');
  assert.ok(!dashJs.includes("typingtest: 'view-typingtest'"), 'typingtest stream footer must never mount on top-level view-typingtest section');
  assert.ok(!dashJs.includes("learningtyping: 'view-learningtyping'"), 'learningtyping stream footer must never mount on top-level view-learningtyping section');

  const backendCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(!backendCode.includes('UserSettingsJSON'), 'Code__15__00061d90.gs must not reference nonexistent UserSettingsJSON column');
  assert.ok(backendCode.includes('readUserSettingsFromRow(usersList[ui], false)'), 'Code__15__00061d90.gs must use readUserSettingsFromRow in handleSendBatchDigestEmail');
  assert.ok(backendCode.includes('function appendMappedSheetRow('), 'Code__15__00061d90.gs must define appendMappedSheetRow helper');
  assert.ok(backendCode.includes("appendMappedSheetRow(sheet, 'MATERIALS'"), 'handleUploadMaterial must use header-mapped appendMappedSheetRow');

  const typingJs = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.ok(typingJs.includes('const safeExamName = escapeHtml(examName);'), 'renderTestHistoryTable must escape examName');

  const videoJs = fs.readFileSync(path.join(ROOT, 'src/features/videoAndTutor.js'), 'utf8');
  assert.ok(videoJs.includes('const safeTitleHtml = escapeHtml(displayTitle);'), 'renderVideoCourseList must escape displayTitle');

  const layoutCss = fs.readFileSync(path.join(ROOT, 'src/styles/layout.css'), 'utf8');
  assert.ok(layoutCss.includes('--rp-vvh'), 'layout.css must bound active modals to visible browser window height (--rp-vvh)');

  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(mediaJs.includes('computeNormalizedWordRangeTimeline'), 'mediaAndDictation.js must use unified computeNormalizedWordRangeTimeline');

  assert.ok(backendCode.includes('handleGetWeeklyErrorTrend'), 'Code__15__00061d90.gs must define handleGetWeeklyErrorTrend');
  assert.ok(backendCode.includes('isStaffOrMonitorAcc'), 'Code__15__00061d90.gs must track isStaffOrMonitorAcc metadata cleanly');
});

test('Turn 3 invariants: single Submit/Pause/Exit controls, WPM surge pitch safety, full audio preload, and strict personal mistake isolation', () => {
  const coreModalsHtml = fs.readFileSync(path.join(ROOT, 'src/templates/modals/core-modals.html'), 'utf8');
  assert.ok(!coreModalsHtml.includes('id="test-header-quick-submit-btn"'), 'core-modals.html must not duplicate Submit in modal header');
  assert.ok(!coreModalsHtml.includes('id="test-header-pause-btn"'), 'core-modals.html must not duplicate Pause in modal header');
  assert.ok(coreModalsHtml.includes('id="test-submit-btn"'), 'core-modals.html must keep single Submit Test button in footer bar');
  assert.ok(coreModalsHtml.includes('id="test-pause-btn"'), 'core-modals.html must keep single Pause button in footer bar');
  assert.ok(coreModalsHtml.includes('id="test-cancel-bottom-btn"'), 'core-modals.html must keep Exit button in footer bar');

  const cbtHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/cbttest.html'), 'utf8');
  assert.ok(!cbtHtml.includes('id="cbt-header-submit-btn"'), 'cbttest.html must not duplicate Submit button in top header');
  assert.ok(cbtHtml.includes('rp-cbt-btn-submit'), 'cbttest.html must keep single Submit button in CBT bottom bar');

  const themePolishCss = fs.readFileSync(path.join(ROOT, 'src/styles/theme-polish.css'), 'utf8');
  assert.ok(
    themePolishCss.includes('#active-test-modal #active-test-footer-bar'),
    'theme-polish.css must style #active-test-footer-bar and .rp-cbt-bottom-bar cleanly inside normal browser window',
  );

  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(
    mediaJs.includes('<audio id="stenoshala-dictation-audio" preload="auto"'),
    'mediaAndDictation.js must preload full passage audio (preload="auto") on dictation & live test mount',
  );
  assert.ok(
    !mediaJs.includes('el.preservesPitch = window.varSpeedSpeakerMode'),
    'WPM Surge must keep preservesPitch=true rather than toggling pitch preservation off mid-stream',
  );
  assert.ok(
    mediaJs.includes('window.applyCurrentWpmSurgeRate'),
    'mediaAndDictation.js must define applyCurrentWpmSurgeRate for continuous non-stalling speed surge',
  );

  const apiCoreJs = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(
    apiCoreJs.includes("s.startsWith('/api/media-proxy')"),
    'rpAudioCacheManager must prebuffer /api/media-proxy audio streams as well as direct URLs',
  );

  const weakJs = fs.readFileSync(path.join(ROOT, 'src/features/weakVaultAndPlanner.js'), 'utf8');
  assert.ok(
    weakJs.includes('_weeklyTrendScrubbedEmptyUid'),
    'weakVaultAndPlanner.js must auto-scrub stale server repeated mistakes when user vault and test history are empty',
  );

  const backendCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(
    backendCode.includes('schemaVersion: 2'),
    'Code__15__00061d90.gs must stamp v2 ownership metadata on saved personal weekly error trends',
  );
  assert.ok(
    backendCode.includes('USER_WEAK_VAULT'),
    'Code__15__00061d90.gs must cross-check USER_WEAK_VAULT in handleGetWeeklyErrorTrend',
  );
});

test('Portal upgrades: F11 native fullscreen, CBT candidate card & palette submit, dashboard/audio removals, full permissions, and Top Repeated Mistakes fallback', () => {
  const communityJs = fs.readFileSync(path.join(ROOT, 'src/features/communityAndAnalytics.js'), 'utf8');
  assert.ok(
    communityJs.includes('rootEl.requestFullscreen') &&
    communityJs.includes('window.requestPortalDevicePermissions'),
    'communityAndAnalytics.js must support F11 native fullscreen and device permissions helper',
  );

  const cbtHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/cbttest.html'), 'utf8');
  assert.ok(cbtHtml.includes('rp-cbt-candidate-card'), 'cbttest.html must display candidate avatar card inside palette');
  assert.ok(cbtHtml.includes('rp-cbt-palette-submit-footer'), 'cbttest.html must place Submit Test button inside CBT palette');

  const dashboardHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/dashboard.html'), 'utf8');
  assert.ok(!dashboardHtml.includes('toppers-discipline-filter-select'), 'dashboard.html must not contain the All Streams topper filter dropdown');

  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(!mediaJs.includes('step2-transcription-meta-banner'), 'mediaAndDictation.js must not render removed Step 2 transcription meta banner');
  assert.ok(!mediaJs.includes('setStenoLoopPoint'), 'mediaAndDictation.js must not expose removed Loop A / Loop B controls');

  const coreModalsHtml = fs.readFileSync(path.join(ROOT, 'src/templates/modals/core-modals.html'), 'utf8');
  assert.ok(
    coreModalsHtml.includes('value="fees"') &&
    coreModalsHtml.includes('value="planner-goals"') &&
    coreModalsHtml.includes('value="buy-plans"'),
    'core-modals.html must include complete Admin Subtab and Student Portal Tab permission checkboxes',
  );

  const profileHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/profile.html'), 'utf8');
  assert.ok(profileHtml.includes('requestPortalDevicePermissions'), 'profile.html must provide browser & device permissions controls');

  const backendCode = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.ok(
    backendCode.includes('parseModernTimeMs') &&
    backendCode.includes('RP_WEEKLY_ERR_V1::') &&
    backendCode.includes("getSheetData('USER_CLOUD_STATE')") &&
    backendCode.includes("getSheetData('TEST_HISTORY')") &&
    backendCode.includes('sendScorecardPdf') &&
    backendCode.includes('sendAccountLifecycleEmail'),
    'Code__15__00061d90.gs must support weekly error trends, PDF scorecard delivery, and account lifecycle emails',
  );

  const weakJs = fs.readFileSync(path.join(ROOT, 'src/features/weakVaultAndPlanner.js'), 'utf8');
  assert.ok(
    weakJs.includes('shouldResetWeakVaultSyncedKeys') &&
    weakJs.includes('const filterByStream = (arr) =>'),
    'weakVaultAndPlanner.js must guard empty vault syncedSet against infinite loops via shouldResetWeakVaultSyncedKeys and apply 7-day priority with all-time fallback in filterByStream',
  );
});

test('Zero preloaded samples/default rules and fast non-blocking Admin Panel architecture', () => {
  const plannerHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/planner-goals.html'), 'utf8');
  assert.ok(!plannerHtml.includes('value="1000"'), 'planner-goals.html must not pre-fill a default 1000 words daily goal');

  const learningHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/learningtyping.html'), 'utf8');
  assert.ok(!learningHtml.includes('value="20"'), 'learningtyping.html must not pre-fill a default 20 backspace limit');

  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  assert.ok(!adminHtml.includes('value="299"'), 'admin.html must not pre-fill default physical book price');
  assert.ok(!adminHtml.includes('value="149"'), 'admin.html must not pre-fill default virtual book price');
  assert.ok(!/id="admin-book-virtual-validity-days"[^>]*value="365"/.test(adminHtml), 'admin.html must not pre-fill default 365-day virtual validity');
  assert.ok(adminHtml.includes('id="admin-live-sync-pill"'), 'admin.html must include non-blocking inline live sync indicator');

  const cbtJs = fs.readFileSync(path.join(ROOT, 'src/features/cbtArena.js'), 'utf8');
  assert.ok(!cbtJs.includes('Load Sample Format'), 'cbtArena.js must not include sample MCQ loader button');
  assert.ok(!cbtJs.includes('What is the capital of India'), 'cbtArena.js must not embed sample MCQ content');

  const mountShellTs = fs.readFileSync(path.join(ROOT, 'src/templates/mountShell.ts'), 'utf8');
  assert.ok(
    mountShellTs.includes('export async function ensureAdminViewMounted') &&
    !mountShellTs.includes("import adminViewHtml from './views/admin.html?raw'"),
    'mountShell.ts must lazy-load heavy admin.html on demand instead of bundling it synchronously on initial boot',
  );

  const apiCoreJs = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(
    apiCoreJs.includes('setTimeout(revealLoaderNow, 280)'),
    'apiAndCore.js must debounce fullscreen loader reveal by 280ms so fast requests never flash a blocking overlay',
  );

  const adminJs = fs.readFileSync(path.join(ROOT, 'src/features/adminPanel.js'), 'utf8');
  assert.ok(
    adminJs.includes("apiCall('getAdminData', reqPayload, true)") &&
    adminJs.includes('setAdminLiveSyncIndicator(') &&
    !adminJs.includes('loadAdminData()'),
    'adminPanel.js must load Admin data non-blockingly via inline sync indicator and zero foreground loadAdminData() calls',
  );

  const stateTs = fs.readFileSync(path.join(ROOT, 'src/core/state.ts'), 'utf8');
  assert.ok(
    stateTs.includes('currentSubtabFilter: Record<string, string>') &&
    stateTs.includes('testDurationMinutes: 0'),
    'state.ts must initialize currentSubtabFilter as an object map and testDurationMinutes as 0',
  );

  const videoJs = fs.readFileSync(path.join(ROOT, 'src/features/videoAndTutor.js'), 'utf8');
  assert.ok(
    videoJs.includes('rpSanitizeUrl'),
    'videoAndTutor.js must import rpSanitizeUrl from formatting.ts',
  );

  const serverTs = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');
  assert.ok(
    serverTs.includes('forceFresh') && serverTs.includes('!cacheInfo.forceFresh'),
    'server.ts proxy cache must honor forceFresh bypass on explicit manual refresh',
  );
});



