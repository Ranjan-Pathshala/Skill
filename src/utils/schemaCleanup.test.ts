import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function createMockSheet(name: string, rows: unknown[][]) {
  const data = rows.map((r) => [...r]);
  return {
    _name: name,
    _rows: data,
    getName: () => name,
    getLastRow: () => data.length,
    getLastColumn: () => data.reduce((max, r) => Math.max(max, r.length), 0),
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => {
        const out: unknown[][] = [];
        for (let r = 0; r < numRows; r++) {
          const src = data[row - 1 + r] || [];
          const rowOut: unknown[] = [];
          for (let c = 0; c < numCols; c++) {
            rowOut.push(src[col - 1 + c] ?? '');
          }
          out.push(rowOut);
        }
        return out;
      },
    }),
    deleteColumn: (col1: number) => {
      for (const r of data) {
        r.splice(col1 - 1, 1);
      }
    },
  };
}

test('Google Sheet schema cleanup removes obsolete sheets and legacy columns without harming real data', () => {
  const codeGs = read('backend/Code.gs');
  const start = codeGs.indexOf('var OBSOLETE_EXTRA_SHEETS_ =');
  const end = codeGs.indexOf('var CACHEABLE_SHEETS =', start);
  assert.ok(start !== -1 && end !== -1, 'Cleanup helper must exist in backend/Code.gs');

  const dirty: string[] = [];
  const invalidated: string[] = [];
  const sheetsMap: Record<string, ReturnType<typeof createMockSheet>> = {
    Sheet1: createMockSheet('Sheet1', []),
    AUDIT_DIFF_LOGS: createMockSheet('AUDIT_DIFF_LOGS', [['AuditID', 'ActorID']]),
    USERS: createMockSheet('USERS', [
      ['UserID', 'UserPreferencesJson', 'Name', 'Email'],
      ['U-1', '{"legacy":true}', 'Ranjan', 'r@example.com'],
    ]),
    MATERIALS: createMockSheet('MATERIALS', [
      ['ID', 'Title', 'ExtraMetaJson', 'TargetBatch'],
      ['M-1', 'Audio 1', '{"old":1}', 'SSC 2026'],
    ]),
    USER_CLOUD_STATE: createMockSheet('USER_CLOUD_STATE', [
      ['UserID', 'WeakOutlines', 'Theme', 'StudyPlannerJson', 'StudyPlannerTrack', 'UpdatedAt'],
      ['U-1', '[]', 'light', '{}', 'SSC', '2026-12-26'],
    ]),
    STAFF_ATTENDANCE: createMockSheet('STAFF_ATTENDANCE', [
      ['LogID', 'Date', 'UserID', 'WorkMode', 'DeskTag', 'Notes'],
      ['SA-1', '2026-12-26', 'U-1', 'WFH', 'Desk-2', 'Reviewed doubts'],
    ]),
  };

  const ss = {
    getSheets: () => Object.values(sheetsMap),
    getSheetByName: (n: string) => sheetsMap[n] || null,
    deleteSheet: (sh: ReturnType<typeof createMockSheet>) => {
      delete sheetsMap[sh._name];
    },
  };

  const sandbox = {
    DbConnectionManager: { markDirty: (n: string) => dirty.push(n) },
    invalidateSheetCache: (n: string) => invalidated.push(n),
  };
  vm.runInNewContext(codeGs.slice(start, end), sandbox);
  const report = (sandbox as unknown as {
    cleanupExtraSheetsAndLegacyColumns_: (s: typeof ss) => {
      deletedSheets: string[];
      deletedColumns: Array<{ sheet: string; column: string }>;
    };
  }).cleanupExtraSheetsAndLegacyColumns_(ss);

  assert.deepEqual([...report.deletedSheets].sort(), ['AUDIT_DIFF_LOGS', 'Sheet1']);
  assert.equal(sheetsMap.AUDIT_DIFF_LOGS, undefined);
  assert.equal(sheetsMap.Sheet1, undefined);
  assert.deepEqual(sheetsMap.USERS._rows, [
    ['UserID', 'Name', 'Email'],
    ['U-1', 'Ranjan', 'r@example.com'],
  ]);
  assert.deepEqual(sheetsMap.MATERIALS._rows, [
    ['ID', 'Title', 'TargetBatch'],
    ['M-1', 'Audio 1', 'SSC 2026'],
  ]);
  assert.deepEqual(sheetsMap.USER_CLOUD_STATE._rows, [
    ['UserID', 'StudyPlannerTrack', 'UpdatedAt'],
    ['U-1', 'SSC', '2026-12-26'],
  ]);
  assert.deepEqual(sheetsMap.STAFF_ATTENDANCE._rows, [
    ['LogID', 'Date', 'UserID', 'WorkMode', 'Notes'],
    ['SA-1', '2026-12-26', 'U-1', 'WFH', 'Reviewed doubts'],
  ]);
  assert.ok(dirty.includes('USERS') && dirty.includes('MATERIALS') && dirty.includes('USER_CLOUD_STATE') && dirty.includes('STAFF_ATTENDANCE'));
  assert.ok(invalidated.includes('AUDIT_DIFF_LOGS'));
});

test('cleanupExtraSheetsAndLegacyColumns_ preserves non-empty Sheet1', () => {
  const codeGs = read('backend/Code.gs');
  const start = codeGs.indexOf('var OBSOLETE_EXTRA_SHEETS_ =');
  const end = codeGs.indexOf('var CACHEABLE_SHEETS =', start);
  const sheetsMap: Record<string, ReturnType<typeof createMockSheet>> = {
    Sheet1: createMockSheet('Sheet1', [['KeepMe'], ['Value']]),
    USERS: createMockSheet('USERS', [['UserID']]),
  };
  const ss = {
    getSheets: () => Object.values(sheetsMap),
    getSheetByName: (n: string) => sheetsMap[n] || null,
    deleteSheet: (sh: ReturnType<typeof createMockSheet>) => { delete sheetsMap[sh._name]; },
  };
  const sandbox = {
    DbConnectionManager: { markDirty: () => {} },
    invalidateSheetCache: () => {},
  };
  vm.runInNewContext(codeGs.slice(start, end), sandbox);
  const report = (sandbox as unknown as {
    cleanupExtraSheetsAndLegacyColumns_: (s: typeof ss) => { deletedSheets: string[] };
  }).cleanupExtraSheetsAndLegacyColumns_(ss);
  assert.deepEqual([...report.deletedSheets], []);
  assert.ok(sheetsMap.Sheet1);
});

test('STAFF_ATTENDANCE registered, AUDIT_DIFF_LOGS removed, and MATERIALS/media-link bugs fixed', () => {
  const codeGs = read('backend/Code.gs');
  const serverTs = read('server.ts');
  const apiCore = read('src/features/apiAndCore.js');
  const rbac = read('src/utils/rbac.ts');

  const schemaStart = codeGs.indexOf('var SHEET_SCHEMAS = {');
  const schemaEnd = codeGs.indexOf('};', schemaStart) + 2;
  const cacheStart = codeGs.indexOf('var CACHEABLE_SHEETS = {');
  const cacheEnd = codeGs.indexOf('};', cacheStart) + 2;
  const sandbox: Record<string, Record<string, unknown>> = {};
  vm.runInNewContext(codeGs.slice(schemaStart, schemaEnd) + '\n' + codeGs.slice(cacheStart, cacheEnd), sandbox);

  assert.ok(sandbox.SHEET_SCHEMAS.STAFF_ATTENDANCE, 'STAFF_ATTENDANCE must be in SHEET_SCHEMAS');
  assert.equal(sandbox.CACHEABLE_SHEETS.STAFF_ATTENDANCE, true, 'STAFF_ATTENDANCE must be in CACHEABLE_SHEETS');
  assert.equal(sandbox.SHEET_SCHEMAS.AUDIT_DIFF_LOGS, undefined, 'AUDIT_DIFF_LOGS must be removed from SHEET_SCHEMAS');
  assert.equal(sandbox.CACHEABLE_SHEETS.AUDIT_DIFF_LOGS, undefined, 'AUDIT_DIFF_LOGS must be removed from CACHEABLE_SHEETS');

  assert.ok(!serverTs.includes('getGranularAuditDiffs'));
  assert.ok(!apiCore.includes('getGranularAuditDiffs'));
  assert.ok(!rbac.includes('getGranularAuditDiffs'));
  assert.ok(!codeGs.includes('function handleGetGranularAuditDiffs'));

  const bulkStart = codeGs.indexOf('function handleBulkUpdateMaterials(');
  const bulkEnd = codeGs.indexOf('function saveMaterialAudioTracksTabular_(', bulkStart);
  assert.ok(!codeGs.slice(bulkStart, bulkEnd).includes('ExtraMetaJson'), 'handleBulkUpdateMaterials must not write ExtraMetaJson');

  const healthStart = codeGs.indexOf('function handleCheckMediaLinksHealth(');
  const healthEnd = codeGs.indexOf('function handleSaveShiftHandoverNote(', healthStart);
  const healthBody = codeGs.slice(healthStart, healthEnd);
  assert.ok(healthBody.includes('m.ContentOrUrl'), 'handleCheckMediaLinksHealth must read MATERIALS.ContentOrUrl');
  assert.ok(healthBody.includes('m.AttachedPdfUrl'), 'handleCheckMediaLinksHealth must read MATERIALS.AttachedPdfUrl');
  assert.ok(!codeGs.includes("getSheetData('FEE_PAYMENTS')"), 'backend/Code.gs must not reference non-existent FEE_PAYMENTS sheet');
  const uCols = new Set(sandbox.SHEET_SCHEMAS.USERS as string[]);
  const csOverlap = Array.from(sandbox.SHEET_SCHEMAS.USER_CLOUD_STATE as string[]).filter((c) => uCols.has(c));
  assert.deepEqual(csOverlap, ['UserID'], 'USER_CLOUD_STATE must not duplicate USERS columns beyond UserID');
  assert.ok(!(sandbox.SHEET_SCHEMAS.STAFF_ATTENDANCE as string[]).includes('DeskTag'), 'STAFF_ATTENDANCE must not include DeskTag');
  assert.ok(!codeGs.includes('function rpClientApiBridge'));
  assert.ok(!codeGs.includes('function maskMobileForDisplay_'));
  assert.ok(!apiCore.includes('rpClientApiBridge'));
});
