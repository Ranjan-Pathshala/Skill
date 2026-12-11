import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { parseNonNegativeStat, resolveAuthoritativeFooterStats } from './portalStats.ts';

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

