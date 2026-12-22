import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  parseNonNegativeStat,
  resolveAuthoritativeFooterStats,
  formatInr,
  sanitizePdfText,
  parseDurationMinutesFromLabel,
  computeDualTimeSpeedSummary,
  resolveHomeworkDateSelection,
  computeCompletionRateSummary,
  computeTypedSpanLineSkipStreak,
  aggregateMinuteTelemetryCheckpoints,
  computeMonthlyAttendanceRate,
} from './portalStats.ts';
import {
  buildDirectNativeDownloadUrl,
  buildStaticHostPdfEmbedCandidates,
} from './mediaProxy.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');
const CODE_GS_PATH = path.join(ROOT_DIR, 'backend', 'Code.gs');

test('parseNonNegativeStat handles zero, numeric strings, and invalid inputs cleanly', () => {
  assert.equal(parseNonNegativeStat(0), 0);
  assert.equal(parseNonNegativeStat('0'), 0);
  assert.equal(parseNonNegativeStat(42.9), 42);
  assert.equal(parseNonNegativeStat(-5), null);
  assert.equal(parseNonNegativeStat(''), null);
  assert.equal(parseNonNegativeStat(null), null);
  assert.equal(parseNonNegativeStat(undefined), null);
});

test('resolveAuthoritativeFooterStats resets totalVisits and totalUsers to 0 even when stale cache had higher counts', () => {
  const result = resolveAuthoritativeFooterStats({
    serverStats: { totalVisits: 0, totalUsers: 0, activeUsers: 1 },
    topLevelState: { totalVisits: 184, totalUsers: 57, activeUsers: 12 },
    cachedStats: { totalVisits: 250, totalUsers: 60, activeUsers: 15 },
    hasAuthoritativeServerStats: true,
  });
  assert.deepEqual(result, { activeUsers: 1, totalUsers: 0, totalVisits: 0 });
});

test('resolveAuthoritativeFooterStats hydrates from localStorage cache only before server stats arrive', () => {
  const preHydrate = resolveAuthoritativeFooterStats({
    serverStats: null,
    topLevelState: {},
    cachedStats: { totalVisits: 88, totalUsers: 19, activeUsers: 3 },
    hasAuthoritativeServerStats: false,
  });
  assert.deepEqual(preHydrate, { activeUsers: 3, totalUsers: 19, totalVisits: 88 });

  // Once server responds with 0 visits (e.g. after deleting ACTIVITY_LOGS rows), 0 must win
  const postServer = resolveAuthoritativeFooterStats({
    serverStats: { totalVisits: 0, totalUsers: 19, activeUsers: 2 },
    topLevelState: preHydrate,
    cachedStats: { totalVisits: 88, totalUsers: 19, activeUsers: 3 },
    hasAuthoritativeServerStats: true,
  });
  assert.deepEqual(postServer, { activeUsers: 2, totalUsers: 19, totalVisits: 0 });
});

test('backend/Code.gs sheet safety invariants: zero clearContents, locked writes & triggers', () => {
  const source = fs.readFileSync(CODE_GS_PATH, 'utf8');
  assert.doesNotThrow(() => new Function(source), 'backend/Code.gs must parse with valid JavaScript syntax');

  // Zero destructive sheet.clearContents() calls before setValues()
  const clearContentsMatches = source.match(/\.clearContents\s*\(/g) || [];
  assert.equal(clearContentsMatches.length, 0, 'backend/Code.gs must not call destructive clearContents()');

  // Critical write actions must be in WRITE_ACTIONS
  const writeActionsMatch = source.match(/var\s+WRITE_ACTIONS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(writeActionsMatch, 'WRITE_ACTIONS map must exist');
  const writeActionsBody = writeActionsMatch[1];
  for (const requiredAction of ['login', 'logActivity', 'sendCommunityJoinInvites']) {
    assert.match(
      writeActionsBody,
      new RegExp(`['"]${requiredAction}['"]\\s*:\\s*true`),
      `${requiredAction} must be in WRITE_ACTIONS so it acquires ScriptLock`
    );
  }

  // All scheduled trigger functions must run through runWithScriptLockAndDb_
  const triggerFns = [
    'runScheduledAutoDeleteMaterials',
    'runScheduledDailyCategoryDigestTrigger',
    'runScheduledDailyTelegramDigestTrigger',
    'runScheduledDailyEmailDigestTrigger',
    'runScheduledWeeklyEmailReportTrigger',
    'runScheduledWeeklyTelegramReportTrigger',
    'runMonthlyActivityLogsArchivalTrigger',
    'runScheduledCloudSpreadsheetBackupTrigger',
    'runScheduledTestHistoryArchivalTrigger',
    'runScheduledLiveTestAutoReminderTrigger',
  ];
  for (const fnName of triggerFns) {
    const fnRegex = new RegExp(`function\\s+${fnName}\\s*\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`);
    const match = source.match(fnRegex);
    assert.ok(match, `Trigger function ${fnName} must exist`);
    assert.match(match[1], /runWithScriptLockAndDb_/, `Trigger ${fnName} must acquire ScriptLock via runWithScriptLockAndDb_`);
  }
});

test('backend/Code.gs runtime behavior: safeSheetCellValue prevents formula injection and getFastTotalVisitsCount resets to 0 when logs are deleted', () => {
  const source = fs.readFileSync(CODE_GS_PATH, 'utf8');

  const createMockSheet = (rows: unknown[][]) => ({
    getLastRow: () => rows.length,
    getLastColumn: () => (rows[0] ? rows[0].length : 0),
    getRange: (r: number, c: number, numR = 1, numC = 1) => ({
      getValues: () => {
        const out: unknown[][] = [];
        for (let i = 0; i < numR; i++) {
          const row = rows[r - 1 + i] || [];
          const slice: unknown[] = [];
          for (let j = 0; j < numC; j++) slice.push(row[c - 1 + j] ?? '');
          out.push(slice);
        }
        return out;
      },
    }),
  });

  const sheetsMap: Record<string, unknown[][]> = {
    ACTIVITY_LOGS: [['LogID', 'UserID', 'UserName', 'ActivityType', 'Details', 'Timestamp']],
    ACTIVITY_LOGS_ARCHIVE: [['LogID', 'UserID', 'UserName', 'ActivityType', 'Details', 'Timestamp', 'ArchivedAt']],
  };
  const propsStore: Record<string, string> = {
    RP_TOTAL_LOGIN_VISITS: '999',
    RP_TOTAL_LOGIN_VISITS_SYNC_MS: String(Date.now()),
  };
  const cacheStore: Record<string, string> = {};

  const sandbox: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name: string) => (sheetsMap[name] ? createMockSheet(sheetsMap[name]) : null),
      }),
      flush: () => {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => (Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null),
        put: (k: string, v: string) => { cacheStore[k] = String(v); },
        remove: (k: string) => { delete cacheStore[k]; },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => (Object.prototype.hasOwnProperty.call(propsStore, k) ? propsStore[k] : null),
        deleteProperty: (k: string) => { delete propsStore[k]; },
      }),
    },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  };

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  const safeSheetCellValue = sandbox.safeSheetCellValue as (v: unknown) => unknown;
  assert.equal(safeSheetCellValue('+919876543210'), "'+919876543210");
  assert.equal(safeSheetCellValue('=SUM(A1:A10)'), "'=SUM(A1:A10)");
  assert.equal(safeSheetCellValue('@HYPERLINK("x")'), "'@HYPERLINK(\"x\")");
  assert.equal(safeSheetCellValue('-cmd|calc'), "'-cmd|calc");
  assert.equal(safeSheetCellValue('-'), '-');
  assert.equal(safeSheetCellValue('-42.5'), '-42.5');
  assert.equal(safeSheetCellValue('Normal Student Name'), 'Normal Student Name');

  const DbConnectionManager = sandbox.DbConnectionManager as { open: () => void; close: () => void };
  const getFastTotalVisitsCount = sandbox.getFastTotalVisitsCount as () => number;
  const incrementFastTotalVisitsCount = sandbox.incrementFastTotalVisitsCount as () => void;

  // 1. Even with legacy stuck RP_TOTAL_LOGIN_VISITS = '999', empty ACTIVITY_LOGS must return 0 and purge legacy props
  DbConnectionManager.open();
  assert.equal(getFastTotalVisitsCount(), 0);
  assert.equal(propsStore.RP_TOTAL_LOGIN_VISITS, undefined);
  assert.equal(propsStore.RP_TOTAL_LOGIN_VISITS_SYNC_MS, undefined);
  DbConnectionManager.close();

  // 2. Adding 2 LOGIN rows + 1 non-LOGIN row in ACTIVITY_LOGS and 1 LOGIN row in archive must return 3
  sheetsMap.ACTIVITY_LOGS.push(
    ['L1', 'U1', 'Alice', 'LOGIN', 'ok', '2026-01-01T00:00:00Z'],
    ['L2', 'U2', 'Bob', 'MATERIAL_DELETE', 'ok', '2026-01-01T00:01:00Z'],
    ['L3', 'U3', 'Cara', 'LOGIN', 'ok', '2026-01-01T00:02:00Z']
  );
  sheetsMap.ACTIVITY_LOGS_ARCHIVE.push(
    ['L0', 'U0', 'Old', 'LOGIN', 'ok', '2025-01-01T00:00:00Z', '2025-05-01T00:00:00Z']
  );
  DbConnectionManager.open();
  incrementFastTotalVisitsCount();
  assert.equal(getFastTotalVisitsCount(), 3);
  DbConnectionManager.close();

  // 3. Deleting all rows again must immediately return 0 once cache invalidates
  sheetsMap.ACTIVITY_LOGS = [sheetsMap.ACTIVITY_LOGS[0]];
  sheetsMap.ACTIVITY_LOGS_ARCHIVE = [sheetsMap.ACTIVITY_LOGS_ARCHIVE[0]];
  DbConnectionManager.open();
  incrementFastTotalVisitsCount();
  assert.equal(getFastTotalVisitsCount(), 0);
  DbConnectionManager.close();
});

test('backend/Code.gs new-sheet resilience: zero raw appendRow, 1-to-1 CACHEABLE_SHEETS, and header auto-healing', () => {
  const source = fs.readFileSync(CODE_GS_PATH, 'utf8');

  // 1. Zero raw .appendRow() calls — all writes go through header-safe appendMappedSheetRow()
  const appendRowMatches = source.match(/\.appendRow\s*\(/g) || [];
  assert.equal(appendRowMatches.length, 0, 'backend/Code.gs must not call raw .appendRow()');

  // 2. Zero legacy un-scoped cache keys or ReviewerRemarks typo
  assert.equal((source.match(/SHEET_CACHE_V37_|RP_ADMIN_DATA_SNAP_V1|RP_SHEETS_INIT_V45|RP_ATTENDANCE_MAP_V1|RP_BATCH_EXPIRY_SWEEP_LOCK/g) || []).length, 0);
  assert.equal((source.match(/['"]ReviewRemarks['"]/g) || []).length, 0, 'SHORTHAND_PADS must use ReviewerRemarks');

  // 3. Runtime VM checks for schema parity, blank-row-1 header healing, and spreadsheet-ID cache isolation
  let activeSpreadsheetId = 'SHEET_OLD_1234567890';
  const createMutableMockSheet = (name: string, initialRows: unknown[][]) => {
    const rows = initialRows.map((r) => r.slice());
    return {
      getName: () => name,
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((m, r) => Math.max(m, r.length), 0),
      getMaxColumns: () => Math.max(26, rows.reduce((m, r) => Math.max(m, r.length), 0)),
      getDataRange: () => ({
        getValues: () => (rows.length ? rows.map((r) => r.slice()) : [['']]),
      }),
      getRange: (r: number, c: number, numR = 1, numC = 1) => ({
        getValues: () => {
          const out: unknown[][] = [];
          for (let i = 0; i < numR; i++) {
            const row = rows[r - 1 + i] || [];
            const slice: unknown[] = [];
            for (let j = 0; j < numC; j++) slice.push(row[c - 1 + j] ?? '');
            out.push(slice);
          }
          return out;
        },
        setValues: (vals: unknown[][]) => {
          for (let i = 0; i < vals.length; i++) {
            const rIdx = r - 1 + i;
            while (rows.length <= rIdx) rows.push([]);
            for (let j = 0; j < vals[i].length; j++) {
              rows[rIdx][c - 1 + j] = vals[i][j];
            }
          }
        },
        setFontWeight: function() { return this; },
        setBackground: function() { return this; },
        setFontColor: function() { return this; },
        setFontFamily: function() { return this; },
        setFontSize: function() { return this; },
        setVerticalAlignment: function() { return this; },
        setHorizontalAlignment: function() { return this; },
        setWrap: function() { return this; },
      }),
      setFrozenRows: () => {},
      _rows: rows,
    };
  };

  const mockSheets: Record<string, ReturnType<typeof createMutableMockSheet>> = {
    USERS: createMutableMockSheet('USERS', [['', '', '']]), // Blank row 1 bug repro!
    SETTINGS: createMutableMockSheet('SETTINGS', [['Key']]), // Partial header repro!
  };
  const cacheStore: Record<string, string> = {};

  const sandbox: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getId: () => activeSpreadsheetId,
        getSheets: () => Object.values(mockSheets),
        getSheetByName: (name: string) => mockSheets[name] || null,
        insertSheet: (name: string) => {
          mockSheets[name] = createMutableMockSheet(name, []);
          return mockSheets[name];
        },
      }),
      flush: () => {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => (Object.prototype.hasOwnProperty.call(cacheStore, k) ? cacheStore[k] : null),
        put: (k: string, v: string) => { cacheStore[k] = String(v); },
        remove: (k: string) => { delete cacheStore[k]; },
        removeAll: (ks: string[]) => { ks.forEach((k) => delete cacheStore[k]); },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => null,
        setProperty: () => {},
        deleteProperty: () => {},
      }),
    },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  };

  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  const SHEET_SCHEMAS = sandbox.SHEET_SCHEMAS as Record<string, string[]>;
  const CACHEABLE_SHEETS = sandbox.CACHEABLE_SHEETS as Record<string, number>;
  const schemaKeys = Object.keys(SHEET_SCHEMAS).sort();
  const cacheKeys = Object.keys(CACHEABLE_SHEETS).sort();
  assert.deepEqual(cacheKeys, schemaKeys, 'CACHEABLE_SHEETS must match SHEET_SCHEMAS 1-to-1');

  const DbConnectionManager = sandbox.DbConnectionManager as { open: () => void; close: () => void; getSpreadsheetCacheTag: () => string };
  const ensureSheetHeadersCached = sandbox.ensureSheetHeadersCached as (sheet: unknown, name: string) => string[];
  const getSheetData = sandbox.getSheetData as (name: string) => unknown[];

  DbConnectionManager.open();
  const tagOld = DbConnectionManager.getSpreadsheetCacheTag();
  // Blank row 1 in USERS must write headers starting at column 1 (index 0), never shifted to column 4!
  const healedUsersHeaders = ensureSheetHeadersCached(mockSheets.USERS, 'USERS');
  assert.equal(healedUsersHeaders[0], 'UserID');
  assert.equal(mockSheets.USERS._rows[0][0], 'UserID');
  assert.equal(mockSheets.USERS._rows[0].length, SHEET_SCHEMAS.USERS.length);

  // Partial header in SETTINGS must append missing 'Value' at column 2 (index 1)
  const healedSettingsHeaders = ensureSheetHeadersCached(mockSheets.SETTINGS, 'SETTINGS');
  assert.deepEqual(Array.from(healedSettingsHeaders), ['Key', 'Value']);

  // Reading empty sheet caches '[]' under spreadsheet-scoped key
  const emptyRows = getSheetData('SETTINGS');
  assert.deepEqual(Array.from(emptyRows), []);
  const scopedKeyOld = `SHEET_CACHE_V38_${tagOld}_SETTINGS`;
  assert.equal(cacheStore[`${scopedKeyOld}_0`], '[]');
  DbConnectionManager.close();

  // Switching to a brand-new spreadsheet ID must produce a distinct cache tag
  activeSpreadsheetId = 'SHEET_BRAND_NEW_999999';
  DbConnectionManager.open();
  const tagNew = DbConnectionManager.getSpreadsheetCacheTag();
  assert.notEqual(tagNew, tagOld);
  DbConnectionManager.close();
});

test('formatInr safely handles undefined, null, NaN, and formatted numbers without throwing', () => {
  assert.equal(formatInr(undefined), '0');
  assert.equal(formatInr(null), '0');
  assert.equal(formatInr('not-a-number'), '0');
  assert.equal(formatInr(-50), '0');
  assert.equal(formatInr(299), '299');
  assert.equal(formatInr('1250'), '1,250');
  assert.equal(formatInr(99.5, 2), '99.50');
});

test('sanitizePdfText normalizes rupee symbols, punctuation, and missing inputs for jsPDF', () => {
  assert.equal(sanitizePdfText(undefined), '-');
  assert.equal(sanitizePdfText(null, 'N/A'), 'N/A');
  assert.equal(sanitizePdfText('  '), '-');
  assert.equal(sanitizePdfText('₹499 — Combo • Valid'), 'Rs. 499 - Combo | Valid');
});

test('parseDurationMinutesFromLabel and computeDualTimeSpeedSummary compute both Rule Time and User Time speeds', () => {
  assert.equal(parseDurationMinutesFromLabel('10 Mins'), 10);
  assert.equal(parseDurationMinutesFromLabel('02:30'), 2.5);
  assert.equal(parseDurationMinutesFromLabel('90s'), 1.5);
  assert.equal(parseDurationMinutesFromLabel('-'), 0);

  const dual = computeDualTimeSpeedSummary({
    TimeDuration: '10 Mins',
    TimeTaken: '5 Mins',
    TotalWord: 400,
    TotalTypedWords: 400,
    CorrectWords: 380,
    AccuracyPercentage: 95,
    GrossSpeed: 40,
    NetSpeed: 38,
  });
  assert.equal(dual.adminGrossWpm, 40);
  assert.equal(dual.adminNetWpm, 38);
  assert.equal(dual.userGrossWpm, 80);
  assert.equal(dual.userNetWpm, 76);
  assert.equal(dual.timeDurationLabel, '10 Mins');
  assert.equal(dual.timeTakenLabel, '5 Mins');
});

test('Pre-launch regression invariants: PWA icons/manifest, CBT sectional lock, Admin rules table, Read-Aloud & 400MB PDF proxy', () => {
  // 1. PWA manifest & exact PNG dimensions
  const manifest = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.json'), 'utf8'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  const iconFiles: Array<[string, number, number]> = [
    ['public/pwa-192x192.png', 192, 192],
    ['public/pwa-512x512.png', 512, 512],
    ['public/pwa-maskable-512x512.png', 512, 512],
    ['public/apple-touch-icon.png', 180, 180],
  ];
  for (const [rel, expW, expH] of iconFiles) {
    const buf = fs.readFileSync(path.resolve(process.cwd(), rel));
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} must be a valid PNG`);
    assert.equal(buf.readUInt32BE(16), expW, `${rel} width must be ${expW}`);
    assert.equal(buf.readUInt32BE(20), expH, `${rel} height must be ${expH}`);
  }
  assert.ok(
    manifest.icons.some((ic: { sizes: string; purpose?: string }) => ic.sizes === '512x512' && ic.purpose === 'maskable'),
    'manifest.json must include a 512x512 maskable icon'
  );

  // 2. CBT strict sectional lock & Submit Test gating
  const cbtSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  assert.ok(cbtSrc.includes('ensureCbtEvaluationRulesLoaded'), 'cbtArena.js must proactively hydrate CBT evaluation rules');
  assert.ok(cbtSrc.includes('syncCbtSubmitButtonsState'), 'cbtArena.js must enforce Submit Test disabled until all sections submitted');
  assert.ok(cbtSrc.includes('isCbtStrictSectionalLockActive'), 'cbtArena.js must enforce strict sectional question lock');
  const cbtHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/cbttest.html'), 'utf8');
  assert.ok(cbtHtml.includes('cbt-bottom-submit-section-btn'), 'cbttest.html must render bottom Submit Section button');
  assert.ok(cbtHtml.includes('cbt-bottom-submit-test-btn'), 'cbttest.html must render bottom Submit Test button');

  // 3. Admin evaluation rules table omits Min Submit Time & Verb Ded.
  const mediaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(!mediaSrc.includes('Min Submit Time / Initial Passage'), 'Admin eval table must omit Min Submit Time');
  assert.ok(!mediaSrc.includes('Verb Ded. / Merged Sections'), 'Admin eval table must omit Verb Ded.');
  assert.ok(mediaSrc.includes('Show Words ('), 'Step 1 of 2 dictation must default to Show Words');
  assert.ok(mediaSrc.includes('_renderReadAloudAlertHtml'), 'Read-Aloud must render structured escaped alerts instead of raw HTML');

  // 4. 400MB PDF server proxy supports disk-backed Range streaming up to 550MB
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes('550 * 1024 * 1024'), 'server.ts must support PDFs up to 550MB via disk Range cache');
});

test('18-point pre-launch fixes: CBT lock/Pause/mobile palette, Landscape Studio, Admin tables/preview, zero HTML download & Telegram cloud sync', () => {
  const adminHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/admin.html'), 'utf8');
  assert.ok(adminHtml.includes('id="group-eval-cbt-sec-nav-mode"'), 'admin.html must expose CBT sectional navigation mode control');
  assert.ok(!adminHtml.includes('id="group-eval-cbt-sec-nav-mode" style="display: none'), 'CBT sectional navigation mode control must remain visible');

  const examsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/exams.css'), 'utf8');
  assert.ok(examsCss.includes('#cbt-pause-exam-btn'), 'exams.css must style CBT Pause button with high contrast');
  assert.ok(examsCss.includes('--rp-cbt-palette-mobile-w'), 'exams.css must unify mobile CBT palette width and edge toggle offset');
  assert.ok(examsCss.includes('#learning-studio-workspace-split'), 'exams.css must configure landscape side-by-side layout for Touch-Typing Studio');

  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  assert.ok(!adminJs.includes('<th class="p-3">ID</th>'), 'Admin Materials table must omit Material ID column');
  assert.ok(adminJs.includes('Complete CBT Question Paper'), 'Admin Material Preview must include full CBT question paper details');
  assert.ok(adminJs.includes('Source Links & Media Tracks'), 'Admin Material Preview must include source links and media tracks');

  const feesJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/feesAndBilling.js'), 'utf8');
  assert.ok(!feesJs.includes("type: 'text/html"), 'feesAndBilling.js must not generate HTML receipt blobs');

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes('buildSafeAttachmentHeader'), 'server.ts must enforce safe non-HTML attachment filenames');

  const gasSrc = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  assert.ok(gasSrc.includes('dismissedInvite::'), 'backend/Code.gs must persist dismissed Telegram invites in USER_PREFERENCES');
});

test('Final 9-point pre-launch checklist invariants', () => {
  // 1. Header Install App removed completely (lives only in Workspace Menu #pwa-install-btn)
  const shellHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/shell.html'), 'utf8');
  const mainTs = fs.readFileSync(path.resolve(process.cwd(), 'src/main.ts'), 'utf8');
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const themeCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/theme-polish.css'), 'utf8');
  assert.ok(!shellHtml.includes('rp-pwa-install-btn'), 'shell.html must not render header Install App button');
  assert.ok(!mainTs.includes('rp-pwa-install-btn'), 'main.ts must not bind removed header Install App button');
  assert.ok(!apiCore.includes('rp-pwa-install-btn'), 'apiAndCore.js must not reference removed header Install App button');
  assert.ok(!themeCss.includes('#rp-pwa-install-btn'), 'theme-polish.css must not include dead header Install App styles');
  assert.ok(shellHtml.includes('id="pwa-install-btn"'), 'shell.html must retain Install App inside Workspace Menu');

  // 2. Live Test range placed inside Words / Strokes column (not Title & Rule column)
  const mediaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(!mediaSrc.includes('Range: ${escapeHtml(meta.rangeLabel)}'), 'Admin Live Test Title column must not contain Range label');
  assert.ok(mediaSrc.includes('<div>${escapeHtml(metricText)}</div>'), 'Admin Live Test Words/Strokes column must host metric + range');

  // 3. CBT sectional lock & free-mode submit consistency
  const cbtSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  assert.ok(cbtSrc.includes('const strictSectionLock = isCbtStrictSectionalLockActive'), 'submitCbtExam must honor strict vs free section lock mode');
  assert.ok(cbtSrc.includes('if (strictLock && sections.length > 1 && !isCurSec)'), 'Strict lock palette must expose only active section questions');

  // 4. Streaming downloads (no RAM buffering stall, no compressed Content-Length truncation, no ignoreEncryption PDF corruption)
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const typingSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  assert.ok(serverSrc.includes('if (!isDownloadMode && cacheKey'), 'server.ts must stream downloads directly instead of buffering in RAM');
  assert.ok(serverSrc.includes('if (contentLength && !isUpstreamEncoded)'), 'server.ts must not forward compressed Content-Length on auto-decompressed bodies');
  assert.ok(!typingSrc.includes('ignoreEncryption: true'), 'downloadItem must never pass ignoreEncryption:true to pdf-lib (corrupts encrypted PDFs)');
  assert.ok(typingSrc.includes('_hasPdfMagicHeader'), 'downloadItem must validate %PDF- magic header before saving PDFs');

  // 5 & 6. Landscape Touch-Typing Studio + Compact Dashboard Live Strip
  const examsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/exams.css'), 'utf8');
  assert.ok(examsCss.includes('@media (orientation: landscape) and (max-height: 360px)'), 'exams.css must protect landscape typing boxes when on-screen keyboard shrinks height');
  assert.ok(mediaSrc.includes("const dashStripEl = document.getElementById('dashboard-live-tests-strip');") && mediaSrc.includes("dashStripEl.style.display = 'none';"), 'Dashboard must hide Live Contests cards while keeping Live Tests tab intact');
  assert.ok(mediaSrc.includes('renderDedicatedLiveTestsTab()'), 'Dedicated Live Tests tab must continue rendering live tests');

  // 7 & 8. Bounded Admin Materials Actions & Complete Hydrated Material Preview
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  assert.ok(themeCss.includes('grid-template-columns: repeat(2, minmax(0, 1fr)) !important;'), 'Admin Materials Actions buttons must stay bounded in a 2x2 grid');
  assert.ok(adminJs.includes('Complete Audio Master Dictation Passage'), 'Admin Material Preview must display Audio Master Dictation Passage');
  assert.ok(adminJs.includes('Inline Dictation Audio Preview'), 'Admin Material Preview must include inline audio player for audio materials');
});

test('Pre-launch full audit, UX isolation, security & performance invariants', () => {
  // 1. Touch-Typing landscape CSS must NEVER force-show #learning-studio-screen-practice outside fullscreen mode
  const examsCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/exams.css'), 'utf8');
  assert.ok(
    !examsCss.match(/#learning-studio-screen-practice\s*\{[^}]*display\s*:\s*flex/i),
    'exams.css must scope landscape practice display:flex to .rp-practice-fs-on so setup screen never leaks'
  );
  assert.ok(
    examsCss.includes('#learning-studio-screen-practice.rp-practice-fs-on'),
    'exams.css must explicitly scope fullscreen landscape Touch-Typing rules to .rp-practice-fs-on'
  );

  // 2. Universal modal scroll-lock & Escape close
  const layoutCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/layout.css'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  assert.ok(layoutCss.includes('html.rp-modal-scroll-locked'), 'layout.css must lock root html scroll when any overlay is open');
  assert.ok(commJs.includes('syncPortalModalScrollLock'), 'communityAndAnalytics.js must expose universal syncPortalModalScrollLock');
  assert.ok(commJs.includes("ev.key !== 'Escape'"), 'communityAndAnalytics.js must support Escape key dismissal for open modals');

  // 3. Session cache ownership & logout purge + tab state resets
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const authNav = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  assert.ok(apiCore.includes('ownerUserId'), 'Fast portal cache must bind to ownerUserId to prevent cross-session leakage');
  assert.ok(apiCore.includes('rp_active_test_autosave_v1'), 'logoutUser must clear active test autosave state');
  assert.ok(authNav.includes("'transcribe-exam-select-modal'"), 'resetTransientViewStateOnTabSwitch must close transcribe-exam-select-modal');
  assert.ok(bookJs.includes('window.resetBookStoreFilters = resetBookStoreFilters'), 'bookStore.js must expose resetBookStoreFilters for clean tab switching');

  // 4. Server route hardening & GitHub Pages + Apps Script static-host routing
  const configTs = fs.readFileSync(path.resolve(process.cwd(), 'src/core/config.ts'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const gasSrc = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');
  assert.ok(configTs.includes("https://script.google.com/macros/s/") && configTs.includes('resolveStandaloneBackendUrl'), 'src/core/config.ts must export DEFAULT_APPS_SCRIPT_URL and resolveStandaloneBackendUrl for GitHub Pages deployments');
  assert.ok(configTs.includes("host.endsWith('.github.io')") && configTs.includes("host.endsWith('.pages.dev')"), 'isKnownStaticHost must recognize GitHub Pages and static CDN hosts');
  assert.ok(serverSrc.includes("app.head('/api/media-proxy', apiMediaLimiter"), 'HEAD /api/media-proxy must be rate-limited');
  assert.ok(serverSrc.includes('verifySessionWithGas') && serverSrc.includes('LIVE_PROCTORING_SESSIONS'), 'Proctoring heartbeat routes must authenticate caller sessions');
  assert.ok(gasSrc.includes('trim().length >= 8'), 'backend/Code.gs isValidPassword must enforce at least 8 characters');

  // 5. Validation, error states, double-submit guards & lazy PDF imports
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const feesJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/feesAndBilling.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const mountShellTs = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/mountShell.ts'), 'utf8');
  assert.ok(adminJs.includes('CBT Question Preview Unavailable'), 'Admin Preview must render visible warning when remote CBT JSON fails');
  assert.ok(adminJs.includes('Expiry Date/Time must be after the Publish Date/Time'), 'Material upload must validate schedule dates');
  assert.ok(!typingJs.includes("import { jsPDF } from 'jspdf'"), 'typingAndEvaluation.js must lazy-load jspdf instead of static import');
  assert.ok(!typingJs.includes("import html2canvas from 'html2canvas'"), 'typingAndEvaluation.js must lazy-load html2canvas instead of static import');
  assert.ok(!feesJs.includes("import { jsPDF } from 'jspdf'"), 'feesAndBilling.js must lazy-load jspdf');
  assert.ok(!bookJs.includes("import { jsPDF } from 'jspdf'"), 'bookStore.js must lazy-load jspdf');
  assert.ok(dashJs.includes('_feedbackSubmitting'), 'handleFeedbackSubmit must guard against rapid duplicate submissions');
  assert.ok(feesJs.includes('_submittingStudentFeeUtr'), 'submitStudentFeeUtrPayment must guard against rapid duplicate submissions');
  assert.ok(bookJs.includes('_submittingBookOrder'), 'submitBookStoreOrder must guard against rapid duplicate submissions');

  // 6. Static host (/api/* bypass) & GitHub Pages compatibility guards
  const mediaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  assert.ok(mountShellTs.includes("isKnownStaticHost()") && mountShellTs.includes('./logo.png'), 'mountShell.ts must avoid 404 /api/media-proxy calls for #app-logo on static hosts');
  assert.ok(mediaSrc.includes('_rpGasProxyUnavailable') && mediaSrc.includes('canTryCloudRelay'), 'mediaAndDictation.js must guard proctoring /api/ calls and enable Apps Script PDF relay fallback on static hosts');
  assert.ok(adminJs.includes("Cloud Mode"), 'adminPanel.js proctoring monitor must gracefully report Cloud Mode on static hosts');
  assert.ok(!authNav.includes('/api/download/'), 'authAndNavigation.js must not reference nonexistent /api/download routes');
  assert.ok(apiCore.includes("DEFAULT_LOGO_CDN_URL"), 'apiAndCore.js must provide CDN logo fallback on static hosts');
});

test('Fast-load & runtime hardening invariants: non-blocking fonts, Apps Script public-stats cache, safe INR formatting, and idempotent listeners', () => {
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  assert.match(indexHtml, /fonts\.googleapis\.com[\s\S]*media="print"/, 'Google Fonts stylesheet must load non-blocking with media="print"');

  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  assert.ok(apiCore.includes('updateOnlineStatus(true)'), 'Boot must pass isInitialBoot=true so updateOnlineStatus does not trigger duplicate initial sync');
  assert.ok(apiCore.includes('requestAnimationFrame'), 'Boot must defer non-critical input clear-icon scanning until after first paint');

  const feesJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/feesAndBilling.js'), 'utf8');
  assert.ok(feesJs.includes('__rpHeaderSpotlightBound'), 'initRpHeaderAndSpotlightEffects must guard against duplicate document listeners');
  assert.ok(!feesJs.match(/\b(?:amount|totalPaid|totalPlanFee|remainingBalance)\.toLocaleString\(/), 'feesAndBilling.js must coerce numeric fields with Number(... || 0) before calling toLocaleString');

  const gasSrc = fs.readFileSync(CODE_GS_PATH, 'utf8');
  assert.ok(gasSrc.includes('RP_PUBLIC_STATS_V1_'), 'backend/Code.gs handleGetPublicStats must use CacheService caching');
  assert.ok(gasSrc.includes("cacheRemoveChunked(cache, 'RP_PUBLIC_STATS_V1_' + ssTag)") || gasSrc.includes("cache.remove('RP_PUBLIC_STATS_V1_' + ssTag)"), 'invalidateSheetCache must purge RP_PUBLIC_STATS_V1_ cache on relevant writes');
});

test('Tab-navigation cancellation, fast open timeouts & installed PWA reliability invariants', () => {
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const authNav = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const swJs = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
  const manifestJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/manifest.json'), 'utf8'));

  // 1. Navigation epoch & pending async action cancellation on tab switch
  assert.ok(apiCore.includes('cancelPendingTabOpenActions'), 'apiAndCore.js must export cancelPendingTabOpenActions');
  assert.ok(apiCore.includes('_rpCancelOnNav'), 'apiAndCore.js must tag cancellable interactive reads with _rpCancelOnNav');
  assert.ok(apiCore.includes('const chunkSize = 120;'), 'streamCollectionOneByOne must use chunkSize 120 to cut sequential roundtrips');
  assert.ok(authNav.includes('cancelPendingTabOpenActions()'), 'resetTransientViewStateOnTabSwitch must cancel pending open actions on tab switch');
  assert.ok(mediaJs.includes('runTimedDirectCorsFetch') && mediaJs.includes('startTabEpoch'), 'openPdfModal must abort direct CORS fetches and guard against tab switches');
  assert.ok(cbtJs.includes('timedCbtFetch') && cbtJs.includes('startTabEpoch'), 'startCbtMockTest must guard against tab switches and time out hung fetches');
  assert.ok(typingJs.includes('startTabEpoch !== (window._rpTabActionEpoch || 0)'), 'openTestComparison must abort async hydration if user switched tabs');
  assert.ok(bookJs.includes('startTabEpoch') && bookJs.includes('dlCtrl.abort()'), 'bookStore.js must guard review hydration and timeout ebook fetches');
  assert.ok(adminJs.includes('timedPreviewFetch') && adminJs.includes('startTabEpoch'), 'previewAdminMaterialItem must guard against tab switches and timeout remote fetches');
  assert.ok(dashJs.includes('_inFlightDashboardSyncPromise'), 'loadMaterials must coalesce with active dashboard sync before firing redundant stream loops');

  // 2. Installed PWA detection, manifest launch_handler, and v7 Service Worker asset precaching & navigate timeout fallback
  assert.ok(apiCore.includes('(display-mode: minimal-ui)') && apiCore.includes('isPwaAlreadyInstalledOnDevice'), 'apiAndCore.js must detect all PWA display modes and already-installed state');
  assert.ok(apiCore.includes("updateViaCache: 'none'"), 'Service Worker registration must use updateViaCache: none');
  assert.ok(/const CACHE_VERSION = 'rp-skill-v(?:[89]|\d{2,})-2026'/.test(swJs), 'public/sw.js must be at least rp-skill-v8-2026');
  assert.ok(swJs.includes('precacheAssetsFromIndexHtml') && swJs.includes('NAVIGATE_NETWORK_TIMEOUT_MS'), 'public/sw.js must precache Vite bundle assets and enforce fast navigate fallback timeout');
  assert.ok(swJs.includes('toCleanResponse'), 'public/sw.js must strip redirected flag cleanly on standalone PWA navigation');
  assert.ok(Array.isArray(manifestJson.launch_handler?.client_mode), 'manifest.json must configure launch_handler.client_mode for reliable app launch');
});

test('Pre-launch readiness: PWA auto-updates, on-demand material hydration, clean PDF loader, and verified PNG emblem assets', () => {
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const videoJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/videoAndTutor.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const swJs = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
  const viteCfg = fs.readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');

  // 1. Auto-update Service Worker infrastructure + build cache version stamping
  assert.ok(swJs.includes('SKIP_WAITING') && swJs.includes("cache: 'no-store'"), 'public/sw.js must support SKIP_WAITING and no-store CDN cache bypass');
  assert.ok(viteCfg.includes('dist/sw.js') || viteCfg.includes("'sw.js'") || viteCfg.includes('sw.js'), 'vite.config.ts must stamp unique per-build CACHE_VERSION into dist/sw.js');
  assert.ok(apiCore.includes('applyPendingSwUpdateIfReady') && apiCore.includes('controllerchange'), 'apiAndCore.js must handle exam-safe automatic SW update activation');
  assert.ok(mediaJs.includes('applyPendingSwUpdateIfReady') && cbtJs.includes('applyPendingSwUpdateIfReady'), 'Exiting an active exam must apply deferred PWA updates');

  // 2. Material readiness, syncing badges & single-flight on-demand hydration
  assert.ok(apiCore.includes('resolveOrHydrateMaterialRecord') && apiCore.includes('isMaterialPayloadHydrated') && apiCore.includes('acquireMaterialOpenLock'), 'apiAndCore.js must provide single-flight material hydration and click locks');
  assert.ok(typingJs.includes('resolveOrHydrateMaterialRecord') && typingJs.includes('data-rp-syncing="1"'), 'typingAndEvaluation.js must show syncing state and hydrate unhydrated materials on demand');
  assert.ok(mediaJs.includes('resolveOrHydrateMaterialRecord') && mediaJs.includes('window.__RP_MEDIA_PROXY_AVAILABLE__ = false'), 'mediaAndDictation.js must hydrate materials on demand and short-circuit on HTTP 404/405');
  assert.ok(!mediaJs.includes('setTimeout(() => {\n          if (typeof window.hideInstantPortalActionLoader'), 'openPdfModal must not prematurely hide loader at 420ms while PDF engine/network is still busy');
  assert.ok(videoJs.includes('resolveOrHydrateMaterialRecord') && cbtJs.includes('resolveOrHydrateMaterialRecord'), 'videoAndTutor.js and cbtArena.js must hydrate unhydrated materials on click');
  assert.ok(dashJs.includes('renderedLoadingState') && dashJs.includes('data-rp-syncing="1"'), 'dashboardAndProfile.js must re-render syncing cards once background loading finishes');

  // 3. Valid PNG icon assets with expected IHDR dimensions
  const expectedIcons = [
    { file: 'public/logo.png', w: 256, h: 256 },
    { file: 'public/pwa-192x192.png', w: 192, h: 192 },
    { file: 'public/pwa-512x512.png', w: 512, h: 512 },
    { file: 'public/pwa-maskable-512x512.png', w: 512, h: 512 },
    { file: 'public/apple-touch-icon.png', w: 180, h: 180 }
  ];
  for (const ic of expectedIcons) {
    const buf = fs.readFileSync(path.resolve(process.cwd(), ic.file));
    assert.strictEqual(buf[0], 0x89, `${ic.file} must start with PNG magic signature`);
    assert.strictEqual(buf.toString('ascii', 1, 4), 'PNG', `${ic.file} must be valid PNG`);
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    assert.strictEqual(width, ic.w, `${ic.file} width must be ${ic.w}`);
    assert.strictEqual(height, ic.h, `${ic.file} height must be ${ic.h}`);
  }
});

test('Live Test hydration, no-tab-jump, Step 1 word-range removal, and fast-load invariants hold', () => {
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const videoJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/videoAndTutor.js'), 'utf8');
  const swJs = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

  // 1. Deferred payload tokens & rule hydration + real background refresh hooks
  assert.ok(apiCore.includes('ensureEvaluationRulesHydrated'), 'apiAndCore.js must provide ensureEvaluationRulesHydrated');
  assert.ok(apiCore.includes('CBT_SHEET:') && apiCore.includes('STREAM_REF:'), 'isMaterialPayloadHydrated must detect deferred STREAM_REF: and CBT_SHEET: tokens');
  assert.ok(!apiCore.includes('renderLiveTestsHub('), 'apiAndCore.js must not call non-existent renderLiveTestsHub');
  assert.ok(!apiCore.includes('window.renderTestHistory('), 'apiAndCore.js must call renderTestHistoryTable, not non-existent renderTestHistory');
  assert.ok(apiCore.includes('renderDedicatedLiveTestsTab') && apiCore.includes('renderTestHistoryTable'), 'background sync must refresh Live Tests and Test History tables');

  // 2. Live Test launch safety: click lock, hydration, valid CBT overrideLiveMinutes, and no forced non-CBT tab switch
  assert.ok(mediaJs.includes('`livetest:${') && mediaJs.includes('acquireMaterialOpenLock(lockKey, 15000)'), 'launchScheduledLiveTest must guard against double-clicks with acquireMaterialOpenLock');
  assert.ok(mediaJs.includes('ensureEvaluationRulesHydrated'), 'launchScheduledLiveTest must hydrate evaluation rules before launch');
  assert.ok(!mediaJs.includes('startCbtMockTest(targetMat.ID, true, lt.durationMins, resolvedRuleKey)'), 'Live CBT must never pass ruleKey string as overrideLiveMinutes');
  assert.ok(!mediaJs.includes("navigateTo('audio', false, true)"), 'Live Audio/Dictation must stay on origin tab instead of jumping to audio tab');
  assert.ok(!mediaJs.includes("navigateTo('pitman', false, true)"), 'Live Pitman must stay on origin tab instead of jumping to pitman tab');
  assert.ok(!mediaJs.includes("navigateTo('typingtest', false, true)"), 'Live Typing must stay on origin tab instead of jumping to typingtest tab');

  // 3. Live Test end/exit stays on origin tab
  assert.ok(cbtJs.includes('_rpLastCbtLiveOriginTab') && cbtJs.includes('Back to Live Tests'), 'CBT exam exit must return to Live Tests origin tab');
  assert.ok(typingJs.includes('portalState.activeTab !== originTab'), 'submitStenoTest must avoid unnecessary tab jumps when already on origin tab');

  // 4. Step 1 of 2 removes Word Range UI and Word X-Y text during Live Tests
  assert.ok(mediaJs.includes('const isLiveExamRender = Boolean(window.activeScheduledLiveTestObj);'), 'Step 1 dictation studio must detect Live Test mode');
  assert.ok(mediaJs.includes("${isLiveExamRender ? '' : `") && !mediaJs.includes('Word Range Configured by Admin'), 'Live Test Step 1 must omit the Word Range card completely');

  // 5. Video Course attached PDF hydration + 0ms SW precache hit + logo preload
  assert.ok(videoJs.includes('preferAttachedPdf: true') && mediaJs.includes('preferAttachedPdf'), 'Video Course attached PDF clicks must prefer AttachedPdfUrl during hydration');
  assert.ok(swJs.includes('await caches.match(req)'), 'sw.js static asset handler must hit precached SHELL_CACHE icons immediately');
  assert.ok(indexHtml.includes('rel="preload" as="image" href="./logo.png"'), 'index.html must preload ./logo.png');
});

test('Deep production hardening: strict postMessage origins, sanitized cover URLs, Brotli compression, and proxy resilience', () => {
  const serverTs = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  const bookJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/bookStore.js'), 'utf8');
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const lazyTs = fs.readFileSync(path.resolve(process.cwd(), 'src/utils/lazyScripts.ts'), 'utf8');

  // 1. Server Brotli + trust proxy + clean /api/* 404 + sw.js no-store + no query session token
  assert.ok(serverTs.includes("app.set('trust proxy', 1)"), 'server.ts must enable trust proxy for reverse-proxy HTTPS/IP accuracy');
  assert.ok(serverTs.includes('zlib.brotliCompress') && serverTs.includes('compressBrotliAsync') && serverTs.includes('brInFlight'), 'server.ts must serve async Brotli compression with in-flight dedupe for JSON and static assets');
  assert.ok(serverTs.includes("app.all('/api/*'"), 'server.ts must return 404 JSON for unknown /api/* routes');
  assert.ok(!serverTs.includes('req.query?.authSessionToken'), 'server.ts must not accept session tokens in URL query parameters');
  assert.ok(serverTs.includes("const isSw = cleanPath === '/sw.js'"), 'server.ts compressed static handler must preserve no-store cache headers for sw.js');

  // 2. Client security & reliability
  assert.ok(!bookJs.includes('rpSanitizeUrl(s, { allowDrive: true }) || s'), 'resolveBookCoverUrl must never fall back to unsanitized URLs');
  assert.ok(apiCore.includes('if (!ev || ev.origin !== window.location.origin) return;'), 'apiAndCore.js postMessage listener must verify same-origin');
  assert.ok(dashJs.includes('if (!event || event.origin !== window.location.origin) return;'), 'dashboardAndProfile.js theme postMessage listener must verify same-origin');
  assert.ok(!mediaJs.includes("evt.origin.includes('youtube.com')"), 'YouTube postMessage listeners must use strict hostname parsing');
  assert.ok(!commJs.includes("document.addEventListener('DOMContentLoaded'"), 'communityAndAnalytics.js must use onDomReady instead of raw DOMContentLoaded');
  assert.ok(lazyTs.includes('chart.js@4.4.4') && lazyTs.includes('chartJsMirror') && lazyTs.includes('d3Mirror'), 'lazyScripts.ts must pin Chart.js and provide CDN fallback mirrors');
});

test('Post-login modal recovery, Live Test loader continuity, Combined card cleanliness, and Homework calendar picker', () => {
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const authJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const dashHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/views/dashboard.html'), 'utf8');

  // 1. Post-login modal visibility & session lock reset (prevents invisible .hidden modals after logout/re-login)
  assert.ok(apiCore.includes('const usesHiddenClassToggle = el.classList.contains(\'rp-pro-modal-backdrop\')'), 'closeAllOpenPortalModalsOnLogout must not add .hidden to display-toggled .modal-backdrop modals');
  assert.ok(apiCore.includes('export function restorePortalModalsForAuthenticatedSession()'), 'apiAndCore.js must export restorePortalModalsForAuthenticatedSession');
  assert.ok(apiCore.includes('export function resetMaterialSessionLocksAndSyncState()'), 'apiAndCore.js must export resetMaterialSessionLocksAndSyncState');
  assert.ok(authJs.includes('restorePortalModalsForAuthenticatedSession') && authJs.includes('resetMaterialSessionLocksAndSyncState'), 'authAndNavigation.js must restore modals and reset locks on login');
  assert.ok(dashJs.includes('restorePortalModalsForAuthenticatedSession'), 'dashboardAndProfile.js must restore modals in setupAuthenticatedUI');

  // 2. Live Test loader continuity & passage metadata prewarming (no 0 Words / 0 Strokes flicker or premature loader hide)
  assert.ok(apiCore.includes('Math.min(35000,'), 'showInstantPortalActionLoader must allow loaders up to 35s for cold Apps Script hydrations');
  assert.ok(apiCore.includes('!window._rpLiveTestLaunchInProgress'), 'cancelPendingTabOpenActions must not hide loader during active Live Test launch');
  assert.ok(mediaJs.includes('function _prewarmUnhydratedLiveTestMaterials('), 'mediaAndDictation.js must prewarm unhydrated Live Test linked materials');
  assert.ok(mediaJs.includes('Loading passage info…'), 'Live Test cards must show loading indicator instead of 0 Words / 0 Strokes while hydrating');

  // 3. Combined Live Test cards must not display underlying chapter/material title
  assert.ok(!mediaJs.includes('(${escapeHtml(st.materialTitle)})'), 'Combined Live Test cards must not display underlying chapter/material name');

  // 4. Homework count below date selector & empty dates unselectable
  assert.ok(dashHtml.includes('id="homework-count-below-date"') && dashHtml.includes('id="homework-calendar-popover"'), 'dashboard.html must place homework count below date selector with custom calendar popover');
  assert.ok(!dashHtml.includes('Daily Homework Tracker</span>\n            <span id="homework-count-badge"'), 'Homework count badge must not sit on the top Daily Homework Tracker heading');
  assert.ok(dashJs.includes('disabled aria-disabled="true"'), 'Empty homework dates must be disabled and unselectable in calendar popover');
});

test('Deep bug fixes & performance optimizations: role sync, background tab refresh, MutationObserver filtering, live countdown fast-path, and Apps Script speed', () => {
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const adminJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/adminPanel.js'), 'utf8');
  const weakJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/weakVaultAndPlanner.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/cbtArena.js'), 'utf8');
  const codeGs = fs.readFileSync(path.resolve(process.cwd(), 'backend/Code.gs'), 'utf8');

  // 1. Live role/permission sync uses canonical 'steno_user' key & real applyAdminTabPermissions()
  assert.ok(!apiCore.includes("localStorage.setItem('rp_skill_user'"), 'Live role sync must persist to steno_user instead of stale rp_skill_user');
  assert.ok(!apiCore.includes("e.key === 'rp_skill_user'"), 'Cross-tab storage listener must listen to steno_user');
  assert.ok(!apiCore.includes('applyAdminGranularPermissionsUI'), 'Dead applyAdminGranularPermissionsUI call must be replaced with applyAdminTabPermissions');
  assert.ok(apiCore.includes('cacheHydrateOnly = false'), 'fetchPublicFooterStats must support cacheHydrateOnly for 0ms logged-in boot');
  assert.ok(apiCore.includes('_rpAuditLogsMemCache'), 'logPortalAction must cache audit logs in memory to avoid repeated JSON.parse/stringify');

  // 2. Background sync refreshes call real exported tab renderers
  assert.ok(apiCore.includes("portalState.activeTab === 'weak-vault'") && apiCore.includes('window.renderDashboardWeakOutlinesVault'), 'weak-vault background refresh must call renderDashboardWeakOutlinesVault');
  assert.ok(apiCore.includes("portalState.activeTab === 'cbt-revision'") && apiCore.includes('window.renderDedicatedCbtRevisionTab'), 'cbt-revision background refresh must call renderDedicatedCbtRevisionTab');
  assert.ok(apiCore.includes("portalState.activeTab === 'attendance-matrix'") && apiCore.includes('window.renderStudentAttendanceMatrixView'), 'attendance-matrix background refresh must call renderStudentAttendanceMatrixView');
  assert.ok(apiCore.includes("portalState.activeTab === 'planner-goals'") && apiCore.includes('window.refreshPlannerAndGoalsTab'), 'planner-goals background refresh must call refreshPlannerAndGoalsTab');

  // 3. MutationObserver layout-thrash prevention & overlay-relevant node filtering
  assert.ok((commJs.includes('isNonLockingFloatingOverlayId') || commJs.includes('NON_LOCKING_POPOVER_IDS')) && commJs.includes('isOverlayRelevantNode'), 'syncImmersiveState must filter non-overlay DOM mutations and exclude small popovers from full-page scroll lock');
  assert.ok(!commJs.includes('window.loadGlobalPortalData'), 'resolveOutlineRequest must use real syncPortalDataInBackground + loadMaterials instead of non-existent loadGlobalPortalData');

  // 4. Live Test second ticker updates countdowns in-place instead of full re-render every second
  assert.ok(mediaJs.includes('phaseChanged') && mediaJs.includes('const tickRes = _updateLiveTestCountdownsInPlace'), 'Live test 1-second ticker must update countdown text in-place and only full re-render on phase change');

  // 5. Admin batch discussion poll ID, CBT loader dismissal on early returns, and ghost race modal fix
  assert.ok(adminJs.includes("getElementById('admin-sub-batch-discussion')"), 'Admin batch discussion poll must check real admin-sub-batch-discussion container ID');
  assert.ok(!adminJs.includes("getElementById('admin-tab-batch-discussion')"), 'Stale admin-tab-batch-discussion ID must be removed');
  assert.ok(!weakJs.includes('window.startPracticeTest'), 'startBatchmateGhostRace must not call non-existent startPracticeTest');
  assert.ok(cbtJs.includes("if (typeof window.hideInstantPortalActionLoader === 'function') window.hideInstantPortalActionLoader();"), 'startCbtMockTest must dismiss action loader before draft prompt and early returns');

  // 6. Backend speed & newest-first homework fix
  assert.ok(codeGs.includes("var homework = getSheetData('HOMEWORK').slice().reverse();"), 'handleGetDashboardData must reverse homework newest-first');
  assert.ok(codeGs.includes('homework: homework.slice(0, 120)'), 'handleGetDashboardData must return up to 120 newest homeworks instead of oldest 15');
  assert.ok(codeGs.includes('function attachCbtQuestionCountsOnly_(materialsList)'), 'Code.gs must include lightweight attachCbtQuestionCountsOnly_ helper for fast dashboard payloads');
  assert.ok(codeGs.includes('var materials = attachCbtQuestionCountsOnly_(rawMaterials);'), 'handleGetDashboardData must use attachCbtQuestionCountsOnly_ instead of serializing full CBT JSONs');
});

test('Large PDFs (400MB), large/video/cross-tab downloads, fullscreen alerts, audio autoplay, close navigation, and mobile UI regressions', () => {
  // 1. Direct native download URL builder (Drive, Docs, GitHub, Gov, YouTube, and unsafe URL blocking)
  const driveDl = buildDirectNativeDownloadUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing', 'pdf');
  assert.equal(driveDl.url, 'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQrStUvWxYz&export=download&confirm=t');
  assert.equal(driveDl.sameTabAttachment, true);

  const ghDl = buildDirectNativeDownloadUrl('https://github.com/org/repo/blob/main/books/large_400mb.pdf', 'pdf');
  assert.equal(ghDl.url, 'https://raw.githubusercontent.com/org/repo/main/books/large_400mb.pdf');

  const govDl = buildDirectNativeDownloadUrl('https://ssc.gov.in/api/attachment/uploads/notice_2026.pdf', 'pdf');
  assert.equal(govDl.url, 'https://ssc.gov.in/api/attachment/uploads/notice_2026.pdf');

  const ytDl = buildDirectNativeDownloadUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'video');
  assert.equal(ytDl.url, '');

  // Unsafe URLs must be rejected
  assert.equal(buildDirectNativeDownloadUrl('javascript:alert(1)', 'pdf').url, '');
  assert.equal(buildDirectNativeDownloadUrl('http://127.0.0.1:3000/secret.pdf', 'pdf').url, '');
  assert.equal(buildDirectNativeDownloadUrl('http://localhost/admin.pdf', 'pdf').url, '');

  // 2. Static-host PDF embed candidates for large Drive / GitHub / Gov PDFs
  const driveEmbed = buildStaticHostPdfEmbedCandidates('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view');
  assert.equal(driveEmbed.kind, 'drive');
  assert.equal(driveEmbed.isDrivePreview, true);
  assert.equal(driveEmbed.primaryUrl, 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview');

  const govEmbed = buildStaticHostPdfEmbedCandidates('https://ssc.gov.in/notice.pdf');
  assert.equal(govEmbed.kind, 'external');
  assert.equal(govEmbed.primaryUrl, 'https://ssc.gov.in/notice.pdf');
  assert.ok(govEmbed.altUrl.startsWith('https://docs.google.com/gview?embedded=true&url='));
  assert.equal(buildStaticHostPdfEmbedCandidates('javascript:alert(1)').primaryUrl, '');

  // 3. Cross-tab downloads survive navigation, video download buttons exist, and no auto-fullscreen / audio autoplay
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/typingAndEvaluation.js'), 'utf8');
  const mediaJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/mediaAndDictation.js'), 'utf8');
  const videoJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/videoAndTutor.js'), 'utf8');
  const commJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/communityAndAnalytics.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const modalsHtml = fs.readFileSync(path.resolve(process.cwd(), 'src/templates/modals/core-modals.html'), 'utf8');
  const themeCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/theme-polish.css'), 'utf8');

  assert.ok(apiCore.includes('const keepAliveOnNav = Boolean(payload && payload._keepAliveOnNav)'), 'apiCall must support _keepAliveOnNav for uninterrupted cross-tab downloads');
  assert.ok(typingJs.includes('_keepAliveOnNav: true'), 'downloadItem cloud relay must set _keepAliveOnNav: true');
  assert.ok(typingJs.includes('_triggerNativeStreamingDownload'), 'downloadItem must support native streaming downloads for videos and >25MB files');
  assert.ok(modalsHtml.includes('id="ref-video-download-btn"'), 'Reference Video modal must expose Download Video button');
  assert.ok(dashJs.includes('title="Download Video"'), 'Dashboard Live Dictation Classes cards must render Download Video button when permitted');

  assert.ok(videoJs.includes('window.requestExamNativeFullscreen(true)'), 'Uploaded Learning Passage must request native fullscreen mode on start');
  assert.ok(typingJs.includes('window.requestExamNativeFullscreen(true)'), 'Skill Typing & Pitman tests must request native fullscreen mode on start');
  assert.ok(mediaJs.includes('window.requestExamNativeFullscreen(true)'), 'Audio Dictation & Touch Studio tests must request native fullscreen mode on start');
  assert.ok(!commJs.includes('Press F11 or Esc to exit browser fullscreen mode.'), 'togglePortalFullscreen must not display F11 exit alert toast');

  assert.ok(!mediaJs.includes('<audio id="universal-audio-player" autoplay'), 'Universal audio player must not auto-play on open');
  assert.ok(!mediaJs.includes("audioEl.dataset.rpAutoPlayWhenReady === 'true' || forceOnError"), 'Drive audio error fallback must not force auto-play when user never clicked Play');

  assert.ok(!typingJs.includes('if (window._returnToOriginTabOnCloseComparison || window.lastOriginTabBeforeTest)'), 'closeModal must only navigate back when _returnToOriginTabOnCloseComparison is true');

  assert.ok(modalsHtml.includes('class="rp-ephemeral-footer-actions"'), 'Custom rule modal footer must use responsive wrapping actions class');
  assert.ok(modalsHtml.includes('<span>Select Evaluation Rule</span>'), 'Select Evaluation Rule heading must allow wrapping instead of ellipsis crushing');
  assert.ok(themeCss.includes('.rp-batchhub-select-slot .rp-batchhub-batch-select'), 'Batch Monitor & Communication select slot must have mobile responsive width rules');
  assert.ok(dashJs.includes('function _positionHomeworkCalendarPopover()'), 'Homework calendar popover must clamp cleanly inside viewport bounds');
  assert.ok(!dashJs.includes('Uploaded on Date •'), 'Homework badge must show clean per-date uploaded count without total suffix');
});

test('Daily Homework Tracker always defaults to todayDate unless user explicitly picked a valid uploaded date', () => {
  // 1. No homework uploaded anywhere -> still defaults to today
  assert.deepEqual(
    resolveHomeworkDateSelection({
      todayDate: '2026-12-13',
      currentSelectedDate: '',
      userExplicitlySelected: false,
      availableDates: [],
    }),
    { targetDate: '2026-12-13', keepUserSelection: false }
  );

  // 2. Homework exists on older dates only -> still defaults to today automatically on initial render
  assert.deepEqual(
    resolveHomeworkDateSelection({
      todayDate: '2026-12-13',
      currentSelectedDate: '2026-12-10',
      userExplicitlySelected: false,
      availableDates: ['2026-12-10', '2026-12-08'],
    }),
    { targetDate: '2026-12-13', keepUserSelection: false }
  );

  // 3. User explicitly clicked an uploaded date -> preserves user selection while items exist
  assert.deepEqual(
    resolveHomeworkDateSelection({
      todayDate: '2026-12-13',
      currentSelectedDate: '2026-12-10',
      userExplicitlySelected: true,
      availableDates: ['2026-12-10', '2026-12-08'],
    }),
    { targetDate: '2026-12-10', keepUserSelection: true }
  );

  // 4. User had picked a date whose homework was later removed -> resets cleanly back to today
  assert.deepEqual(
    resolveHomeworkDateSelection({
      todayDate: '2026-12-13',
      currentSelectedDate: '2026-12-10',
      userExplicitlySelected: true,
      availableDates: ['2026-12-08'],
    }),
    { targetDate: '2026-12-13', keepUserSelection: false }
  );

  const dashJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/dashboardAndProfile.js'), 'utf8');
  const authJs = fs.readFileSync(path.resolve(process.cwd(), 'src/features/authAndNavigation.js'), 'utf8');
  const apiCore = fs.readFileSync(path.resolve(process.cwd(), 'src/features/apiAndCore.js'), 'utf8');

  assert.ok(!dashJs.includes("pickerLabel.textContent = 'No Homework Dates'"), 'Homework picker must show formatted date instead of "No Homework Dates"');
  assert.ok(dashJs.includes('resolveHomeworkDateSelection({'), 'renderHomework must use resolveHomeworkDateSelection');
  assert.ok(dashJs.includes('export function stopDashboardAutoTimers()'), 'dashboardAndProfile.js must export stopDashboardAutoTimers for logout cleanup');
  assert.ok(apiCore.includes("window.stopDashboardAutoTimers === 'function'"), 'cleanupAllAuthAndSessionResources must invoke stopDashboardAutoTimers');
  assert.ok(authJs.includes('!isAuthVisible || document.hidden || _showcaseAutoScrollPaused'), 'Showcase marquee RAF loop must stop when auth view is hidden');
});

test('Planner, Attendance Calendar, History Table, and Detailed Scorecard math & layout refactors', () => {
  // 1. Completion Rate never falsely hits 100% when words remain unreached or mismatched
  const partialTimed = computeCompletionRateSummary({
    matchingWords: 200,
    typedWords: 210,
    evaluatedWords: 210,
    fullPassageWords: 800,
  });
  assert.equal(partialTimed.targetPassageWords, 800);
  assert.equal(partialTimed.completionPct, 25);
  assert.equal(partialTimed.unreachedWords, 590);

  const mismatchedFull = computeCompletionRateSummary({
    matchingWords: 750,
    typedWords: 800,
    evaluatedWords: 800,
    fullPassageWords: 800,
  });
  assert.equal(mismatchedFull.completionPct, 93.8);

  // 2. Typed-span Line-Skip ignores trailing unreached reference words after last matched word
  const master50 = Array.from({ length: 50 }, (_, idx) => `w${idx + 1}`);
  const typedFirst20 = master50.slice(0, 20);
  assert.equal(
    computeTypedSpanLineSkipStreak(master50, typedFirst20, 7),
    0,
    'Unreached trailing words due to time expiry must not count as a mid-test Line-Skip'
  );

  // Real mid-passage line-skip of 9 words between w4 and w14 MUST still be detected
  const typedWithRealSkip = [...master50.slice(0, 4), ...master50.slice(13, 25)];
  assert.equal(
    computeTypedSpanLineSkipStreak(master50, typedWithRealSkip, 7),
    9,
    'Mid-passage skipped line of 9 words inside typed span must be detected'
  );

  // 3. Minute-by-Minute telemetry aggregator captures full M1..M10 duration cleanly
  const tenMinCheckpoints = [];
  for (let sec = 15; sec <= 600; sec += 15) {
    const mins = sec / 60;
    tenMinCheckpoints.push({
      elapsedMs: sec * 1000,
      words: Math.round(mins * 80),
      errors: Math.floor(mins),
    });
  }
  const minuteSlices = aggregateMinuteTelemetryCheckpoints(tenMinCheckpoints);
  assert.equal(minuteSlices.length, 10, '10-minute test must record M1 through M10 slices');
  assert.equal(minuteSlices[0].minute, 1);
  assert.equal(minuteSlices[9].minute, 10);
  assert.equal(minuteSlices[9].cumWords, 800);

  // 4. Current-month Attendance Rate divides by elapsed days rather than full month length
  const currentMonthAtt = computeMonthlyAttendanceRate({
    activeDaysCount: 8,
    daysInMonth: 31,
    isCurrentMonth: true,
    elapsedDaysInMonth: 17,
  });
  assert.equal(currentMonthAtt.denominatorDays, 17);
  assert.equal(currentMonthAtt.attendancePct, 47);

  // 5. Source & template invariants for Planner, Attendance, History Table & Scorecard Modal
  const plannerHtml = fs.readFileSync(path.resolve(ROOT_DIR, 'src/templates/views/planner-goals.html'), 'utf8');
  const attendanceHtml = fs.readFileSync(path.resolve(ROOT_DIR, 'src/templates/views/attendance-matrix.html'), 'utf8');
  const testHtml = fs.readFileSync(path.resolve(ROOT_DIR, 'src/templates/views/test.html'), 'utf8');
  const coreModalsHtml = fs.readFileSync(path.resolve(ROOT_DIR, 'src/templates/modals/core-modals.html'), 'utf8');
  const typingJs = fs.readFileSync(path.resolve(ROOT_DIR, 'src/features/typingAndEvaluation.js'), 'utf8');
  const hooksJs = fs.readFileSync(path.resolve(ROOT_DIR, 'src/features/registerHooks.js'), 'utf8');
  const dashJs = fs.readFileSync(path.resolve(ROOT_DIR, 'src/features/dashboardAndProfile.js'), 'utf8');
  const polishCss = fs.readFileSync(path.resolve(ROOT_DIR, 'src/styles/theme-polish.css'), 'utf8');

  assert.ok(!plannerHtml.includes('id="daily-goal-active-saved-banner"'), 'Redundant active goal saved banner must be removed');
  assert.ok(plannerHtml.includes('Clear Week'), 'Planner reset action must be labeled Clear Week');
  assert.ok(!attendanceHtml.includes('<input type="month" id="student-attendance-month-picker"'), 'Duplicate month input must be hidden');
  assert.ok(testHtml.includes('id="history-prev-btn"') && testHtml.includes('id="history-next-btn"'), 'History pagination buttons must have explicit IDs for single-page hiding');
  assert.ok(typingJs.includes('Speed (Rule / User)') && typingJs.includes('>View Scorecard<'), 'History table must merge speed columns and use compact View Scorecard action');
  assert.ok(!typingJs.includes('container.appendChild(createInlineDataLoadStatusEl(false))'), 'Debug All Material Loaded badge must not be appended to test history');
  assert.ok(typingJs.includes('Scoring Formula:') && typingJs.includes('Show verified words ▾'), 'Scorecard must display scoring formula and collapse Section H by default');
  assert.ok(hooksJs.includes('computeTypedSpanLineSkipStreak(oTokens, tTokens, 7)'), 'Forensic Line-Skip must use typed-span alignment helper');
  assert.ok(!dashJs.includes('id="comparison-heatmap-toggle-btn"'), 'Static Heatmap ON pill must be removed');
  assert.ok(polishCss.includes('grid-template-columns: repeat(4, minmax(0, 1fr))'), 'Scorecard KPI grid must use balanced 4x2 desktop columns');
  assert.ok(coreModalsHtml.includes('opacity: 0.025'), 'Reader modal watermark must stay light over tables and charts');
});




