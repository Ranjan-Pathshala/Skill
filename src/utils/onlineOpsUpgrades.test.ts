import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  parseBulkCourierTrackingCsv,
  buildCourierWhatsAppMessage,
  escapeCsvCell,
} from './bookShipping.ts';
import { escapeJsSingleQuoteArg } from './htmlSafe.ts';

const ROOT = process.cwd();
const readText = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractFunctionSource(source: string, fnName: string): string {
  const marker = `function ${fnName}(`;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `Expected function ${fnName} to exist in backend/Code.gs`);
  const braceStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Could not find closing brace for ${fnName}`);
}

test('escapeJsSingleQuoteArg safely neutralizes quote, backslash, newline, and tag breakout', () => {
  const raw = "D'Souza\\x\n<script>alert('1')</script>";
  const encoded = escapeJsSingleQuoteArg(raw);
  assert.doesNotMatch(encoded, /[<>"]/);
  assert.match(encoded, /\\&#39;/);
  assert.match(encoded, /\\\\/);
  assert.match(encoded, /\\n/);
  assert.match(encoded, /\\x3cscript\\x3e/);
});

test('escapeCsvCell quotes commas/quotes and neutralizes spreadsheet formula prefixes', () => {
  assert.equal(escapeCsvCell('India Post, Speed'), '"India Post, Speed"');
  assert.equal(escapeCsvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('+12345'), '"\'+12345"');
  assert.equal(escapeCsvCell('@SUM(A1)'), '"\'@SUM(A1)"');
});

test('parseBulkCourierTrackingCsv handles header, quoted commas, RTO/RETURNED, and rejects bad statuses', () => {
  const csv = [
    'OrderID,CourierPartner,TrackingNumber,Status',
    'ORD-101,"India Post, Speed",EE123456789IN,shipped',
    'ORD-102,Delhivery,DL998877,DELIVERED',
    'ORD-103,DTDC,DT555,RETURNED',
    'ORD-104,,,SHIPPED',
    ',BlueDart,BD111,SHIPPED',
    'ORD-105,DTDC,,rto',
    'ORD-106,Delhivery,DL111,CANCELLED',
    'ORD-107,Delhivery,DL222,DELIVRED',
  ].join('\n');

  const res = parseBulkCourierTrackingCsv(csv);
  assert.equal(res.entries.length, 4);
  assert.equal(res.skipped, 4);
  assert.equal(res.errors.length, 4);
  assert.match(res.errors[2], /Invalid status "CANCELLED"/);
  assert.match(res.errors[3], /Invalid status "DELIVRED"/);

  assert.deepEqual(res.entries[0], {
    orderId: 'ORD-101',
    courierPartner: 'India Post, Speed',
    trackingNumber: 'EE123456789IN',
    status: 'SHIPPED',
  });
  assert.equal(res.entries[1].status, 'DELIVERED');
  assert.equal(res.entries[2].status, 'RTO');
  assert.equal(res.entries[3].status, 'RTO');

  const empty = parseBulkCourierTrackingCsv('   ');
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.errors.length, 1);
});

test('buildCourierWhatsAppMessage includes tracking link when tracking exists and omits when absent', () => {
  const withTrack = buildCourierWhatsAppMessage({
    orderId: 'ORD-901',
    userName: 'Aarav',
    bookTitle: 'Pitman Volume 1',
    status: 'SHIPPED',
    courierName: 'Delhivery',
    trackingNumber: 'DL123456',
  });
  assert.match(withTrack, /Hello Aarav,/);
  assert.match(withTrack, /ORD-901/);
  assert.match(withTrack, /Pitman Volume 1/);
  assert.match(withTrack, /DL123456/);
  assert.match(withTrack, /https:\/\/www\.delhivery\.com\/track\/package\/DL123456/);

  const noTrack = buildCourierWhatsAppMessage({
    orderId: 'ORD-902',
    userName: 'Priya',
    bookTitle: 'Speed Dictation Book',
    status: 'APPROVED',
    courierName: 'Courier Partner',
    trackingNumber: '-',
  });
  assert.match(noTrack, /ORD-902/);
  assert.doesNotMatch(noTrack, /Track Parcel:/);
  assert.doesNotMatch(noTrack, /Tracking \/ AWB:/);
});

test('Code.gs pruneOldDriveSpreadsheetBackups_ keeps latest 10, ignores unrelated files, and guards NaN maxKeep', () => {
  const codeGs = readText('backend/Code.gs');
  const fnSrc = extractFunctionSource(codeGs, 'pruneOldDriveSpreadsheetBackups_');
  const files: Array<{ name: string; createdMs: number; trashed: boolean }> = [];
  for (let i = 1; i <= 13; i++) {
    files.push({
      name: `RP_Skill_Backup_2026-12-${String(i).padStart(2, '0')}_0200`,
      createdMs: Date.UTC(2026, 11, i, 2, 0, 0),
      trashed: false,
    });
  }
  files.push({ name: 'Other_File_Keep', createdMs: Date.UTC(2020, 0, 1), trashed: false });
  files.push({ name: 'RP_Skill_Backup_2025-01-01_0000', createdMs: Date.UTC(2025, 0, 1), trashed: true });

  const makeMockFolder = () => {
    const mockFiles = files.map((item) => ({
      getName: () => item.name,
      isTrashed: () => item.trashed,
      getDateCreated: () => new Date(item.createdMs),
      setTrashed: (val: boolean) => { item.trashed = val; },
    }));
    let idx = 0;
    return {
      getFiles: () => ({
        hasNext: () => idx < mockFiles.length,
        next: () => mockFiles[idx++],
      }),
    };
  };

  const sandbox = { Math, Number, String, parseInt, isNaN };
  vm.createContext(sandbox);
  vm.runInContext(fnSrc, sandbox);
  const pruned = vm.runInContext('pruneOldDriveSpreadsheetBackups_(folder, "not-a-number")', Object.assign(sandbox, { folder: makeMockFolder() }));

  assert.equal(pruned, 3);
  const activeBackups = files.filter((f) => f.name.startsWith('RP_Skill_Backup_') && !f.trashed);
  assert.equal(activeBackups.length, 10);
  assert.equal(files.find((f) => f.name === 'Other_File_Keep')?.trashed, false);
  assert.equal(files.find((f) => f.name === 'RP_Skill_Backup_2026-12-01_0200')?.trashed, true);
  assert.equal(files.find((f) => f.name === 'RP_Skill_Backup_2026-12-04_0200')?.trashed, false);
});

test('Code.gs autoCloseStaleStaffShifts_ works on both v3 sheets and legacy DeskTag-shifted sheets', () => {
  const codeGs = readText('backend/Code.gs');
  const colMapSrc = extractFunctionSource(codeGs, 'getStaffAttendanceColMap_');
  const writeSrc = extractFunctionSource(codeGs, 'writeStaffAttendanceClosure_');
  const fnSrc = extractFunctionSource(codeGs, 'autoCloseStaleStaffShifts_');
  const now = Date.UTC(2026, 11, 26, 12, 0, 0);
  const staleIn = new Date(now - 20 * 60 * 60 * 1000).toISOString();
  const freshIn = new Date(now - 4 * 60 * 60 * 1000).toISOString();

  // Include legacy DeskTag column to verify header-name mapping prevents column-shift corruption
  const rows: any[][] = [
    ['LogID', 'Date', 'UserID', 'Name', 'Role', 'WorkMode', 'DeskTag', 'ShiftTag', 'CheckInAt', 'CheckOutAt', 'DurationMinutes', 'Status', 'Notes'],
    ['S1', '2026-12-25', 'U1', 'Staff 1', 'staff', 'WFH', 'DESK-1', 'Morning', staleIn, '', 0, 'CHECKED_IN', 'Start shift'],
    ['S2', '2026-12-26', 'U2', 'Staff 2', 'staff', 'WFH', 'DESK-2', 'Evening', freshIn, '', 0, 'CHECKED_IN', 'Active'],
  ];
  let dirty = false;
  let invalidated = false;
  const mockSheet = {
    getDataRange: () => ({ getValues: () => rows }),
    getRange: (r: number, c: number, _nr?: number, _nc?: number) => ({
      setValue: (v: any) => { rows[r - 1][c - 1] = v; },
      setValues: (vals: any[][]) => {
        vals[0].forEach((v, offset) => { rows[r - 1][c - 1 + offset] = v; });
      },
    }),
  };
  const sandbox = {
    Array,
    Math,
    Number,
    String,
    Date: class MockDate extends Date {
      constructor(...args: any[]) {
        if (args.length === 0) super(now);
        else super(args[0]);
      }
      static now() { return now; }
    },
    isNaN,
    DbConnectionManager: { markDirty: () => { dirty = true; } },
    invalidateSheetCache: () => { invalidated = true; },
    getOrCreateStaffAttendanceSheet_: () => mockSheet,
    mockSheet,
  };
  vm.createContext(sandbox);
  vm.runInContext(colMapSrc + '\n' + writeSrc + '\n' + fnSrc, sandbox);
  const closed = vm.runInContext('autoCloseStaleStaffShifts_(16, mockSheet)', sandbox);

  assert.equal(closed, 1);
  assert.equal(dirty, true);
  assert.equal(invalidated, true);
  assert.equal(rows[1][11], 'AUTO_CLOSED');
  assert.equal(rows[1][10], 720);
  assert.match(String(rows[1][12]), /Auto-closed after >16h/);
  assert.equal(rows[2][11], 'CHECKED_IN');
  assert.equal(rows[2][10], 0);
});

test('Code.gs computeShiftAutoOutputCounts_ buckets activity logs strictly inside shift window', () => {
  const codeGs = readText('backend/Code.gs');
  const fnSrc = extractFunctionSource(codeGs, 'computeShiftAutoOutputCounts_');
  const activityRows = [
    { UserID: 'staff1', ActivityType: 'MATERIAL_UPLOAD', Timestamp: '2026-12-26T04:30:00Z' },
    { UserID: 'STAFF1', ActivityType: 'SHORTHAND_PAD_REVIEW', Timestamp: '2026-12-26T05:00:00Z' },
    { UserID: 'staff1', ActivityType: 'FEE_PAYMENT_VERIFIED', Timestamp: '2026-12-26T06:00:00Z' },
    { UserID: 'staff1', ActivityType: 'BOOK_COURIER_ASSIGNED', Timestamp: '2026-12-26T07:00:00Z' },
    { UserID: 'staff1', ActivityType: 'OUTLINE_REPLY_SENT', Timestamp: '2026-12-26T08:00:00Z' },
    { UserID: 'staff1', ActivityType: 'MATERIAL_UPLOAD', Timestamp: '2026-12-26T12:00:00Z' },
    { UserID: 'other', ActivityType: 'BOOK_COURIER_ASSIGNED', Timestamp: '2026-12-26T06:30:00Z' },
  ];
  const sandbox = { Array, String, Date, isNaN, activityRows };
  vm.createContext(sandbox);
  vm.runInContext(fnSrc, sandbox);
  const res = vm.runInContext(
    'computeShiftAutoOutputCounts_(activityRows, "staff1", "2026-12-26T04:00:00Z", "2026-12-26T09:00:00Z")',
    sandbox,
  );
  assert.equal(res.total, 5);
  assert.equal(res.materials, 1);
  assert.equal(res.reviews, 1);
  assert.equal(res.fees, 1);
  assert.equal(res.orders, 1);
  assert.equal(res.replies, 1);
  assert.match(String(res.summary), /1 Mat.*1 Rev.*1 Fee.*1 Ord.*1 Rep/);
});

test('Code.gs handleSaveBookOrderTracking only queues dispatch email for SHIPPED status', () => {
  const codeGs = readText('backend/Code.gs');
  const fnSrc = extractFunctionSource(codeGs, 'handleSaveBookOrderTracking');
  let emailsQueued = 0;
  const sandbox = {
    String,
    sanitizeInput: (s: string) => s,
    handleUpdateBookOrderStatus: () => ({ success: true }),
    handleLogActivity: () => {},
    getSheetData: () => [{ OrderID: 'O-1', UserEmail: 'a@b.com', UserName: 'Test', BookTitle: 'Book', UserID: 'U1' }],
    buildCourierTrackingUrlServer_: () => 'https://www.delhivery.com/track/package/T1',
    enqueueEmailQueueItem_: () => { emailsQueued++; },
  };
  vm.createContext(sandbox);
  vm.runInContext(fnSrc, sandbox);

  vm.runInContext('handleSaveBookOrderTracking({ orderId: "O-1", courierName: "Delhivery", trackingNumber: "T1", status: "DELIVERED" })', sandbox);
  assert.equal(emailsQueued, 0);

  vm.runInContext('handleSaveBookOrderTracking({ orderId: "O-1", courierName: "Delhivery", trackingNumber: "T1", status: "RTO" })', sandbox);
  assert.equal(emailsQueued, 0);

  vm.runInContext('handleSaveBookOrderTracking({ orderId: "O-1", courierName: "Delhivery", trackingNumber: "T1", status: "SHIPPED" })', sandbox);
  assert.equal(emailsQueued, 1);
});

test('Code.gs handleBulkSaveBookOrderTracking rejects invalid statuses, routes DELIVERED/RTO without dispatch email, and reports truncatedCount', () => {
  const codeGs = readText('backend/Code.gs');
  const fnSrc = extractFunctionSource(codeGs, 'handleBulkSaveBookOrderTracking');
  const trackingCalls: string[] = [];
  const statusCalls: Array<{ orderId: string; status: string }> = [];
  const logs: any[] = [];
  const entries = [
    { orderId: 'O-1', courierPartner: 'Delhivery', trackingNumber: 'T1', status: 'SHIPPED' },
    { orderId: 'O-2', courierPartner: 'DTDC', trackingNumber: 'T2', status: 'DELIVERED' },
    { orderId: 'O-3', courierPartner: 'India Post', trackingNumber: 'T3', status: 'RETURNED' },
    { orderId: '', courierPartner: 'DTDC', trackingNumber: 'T4', status: 'SHIPPED' },
    { orderId: 'O-5', courierPartner: 'DTDC', trackingNumber: 'T5', status: 'CANCELLED' },
  ];
  const sandbox = {
    Array,
    Math,
    String,
    sanitizeInput: (s: string) => s,
    handleUpdateBookOrderStatus: (p: any) => {
      statusCalls.push({ orderId: p.orderId, status: p.status });
      return { success: true };
    },
    handleSaveBookOrderTracking: (p: any) => {
      trackingCalls.push(p.orderId);
      return { success: true };
    },
    handleLogActivity: (p: any) => { logs.push(p); },
    payload: { _verifiedUserId: 'ADMIN1', _verifiedRole: 'admin', entries },
  };
  vm.createContext(sandbox);
  vm.runInContext(fnSrc, sandbox);
  const res = vm.runInContext('handleBulkSaveBookOrderTracking(payload)', sandbox);

  assert.equal(res.success, true);
  assert.equal(res.updatedCount, 3);
  assert.equal(res.failedCount, 2);
  assert.equal(res.truncatedCount, 0);
  assert.deepEqual(trackingCalls, ['O-1']);
  assert.deepEqual(statusCalls, [
    { orderId: 'O-2', status: 'DELIVERED' },
    { orderId: 'O-3', status: 'RTO' },
  ]);
  assert.equal(logs.length, 1);

  const manyEntries = Array.from({ length: 205 }, (_, i) => ({
    orderId: `O-${i}`,
    courierPartner: 'Delhivery',
    trackingNumber: `T-${i}`,
    status: 'DELIVERED',
  }));
  const truncRes = vm.runInContext('handleBulkSaveBookOrderTracking(manyPayload)', Object.assign(sandbox, {
    manyPayload: { _verifiedUserId: 'ADMIN1', _verifiedRole: 'admin', entries: manyEntries },
  }));
  assert.equal(truncRes.truncatedCount, 5);
  assert.match(String(truncRes.message), /5 skipped over 200-row limit/);
});

test('CI workflow, backend, server proxy, RBAC, and deploy checker wire all v3.1 online ops upgrades', () => {
  const workflow = readText('.github/workflows/deploy-pages.yml');
  assert.match(workflow, /npm run lint/);
  assert.match(workflow, /npm run check:safety/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /verify-deploy-readiness\.mjs/);
  assert.match(workflow, /actions\/checkout@v6/);
  assert.match(workflow, /actions\/setup-node@v6/);
  assert.match(workflow, /actions\/configure-pages@v6/);
  assert.match(workflow, /actions\/upload-pages-artifact@v5/);
  assert.match(workflow, /include-hidden-files:\s*true/);
  assert.match(workflow, /test -f dist\/\.nojekyll/);
  assert.match(workflow, /actions\/deploy-pages@v5/);
  assert.match(workflow, /continue-on-error:\s*true/);
  assert.match(workflow, /EXPECTED_BACKEND_SCHEMA_VERSION/);
  assert.ok(!workflow.includes('schema-clean-v3'), 'Workflow must not hardcode stale schema-clean-v3');
  assert.match(workflow, /GAS_URL:\s*\$\{\{\s*vars\.VITE_APPS_SCRIPT_URL\s*\}\}/);
  assert.match(readText('backend/Code.gs'), /reqAction === 'ping' \|\| reqAction === 'health'/);
  const apiCore = readText('src/features/apiAndCore.js');
  assert.match(apiCore, /const verified = await verifyUserSession\(true\);/);
  assert.match(apiCore, /Promise\.resolve\(verifyUserSession\(false\)\)\.catch\(\(\) => \{\}\);/);

  const codeGs = readText('backend/Code.gs');
  assert.match(codeGs, /'bulkSaveBookOrderTracking': true/);
  assert.match(codeGs, /'saveStudentFxPrefs': true/);
  assert.match(codeGs, /case 'bulkSaveBookOrderTracking':/);
  assert.match(codeGs, /bulkSaveBookOrderTracking: \['books'\]/);
  assert.match(codeGs, /'RTO'/);
  assert.match(codeGs, /pruneOldDriveSpreadsheetBackups_\(targetFolder, maxKeepBackups\)/);
  assert.match(codeGs, /autoCloseStaleStaffShifts_\(16\)/);
  assert.match(codeGs, /if \(isManager\) \{\s*try \{\s*autoClosedNow = autoCloseStaleStaffShifts_\(16, sh\);/);
  assert.match(codeGs, /shadowfax/);
  assert.match(codeGs, /tpcindia\.com/);

  const serverTs = readText('server.ts');
  assert.match(serverTs, /'bulkSaveBookOrderTracking'/);
  const rbacTs = readText('src/utils/rbac.ts');
  assert.match(rbacTs, /'bulkSaveBookOrderTracking'/);
  const checker = readText('scripts/verify-deploy-readiness.mjs');
  assert.match(checker, /'bulkSaveBookOrderTracking'/);
  const adminHtml = readText('src/templates/views/admin.html');
  assert.match(adminHtml, /id="admin-book-bulk-csv-panel"/);
  assert.match(adminHtml, /value="rto"/);
  const bookStore = readText('src/features/bookStore.js');
  assert.match(bookStore, /copyAdminBookTrackingWhatsApp/);
  assert.match(bookStore, /applyBulkCourierTrackingCsv/);
  assert.match(bookStore, /preserveTerminalStatus/);
  assert.match(bookStore, /escapeCsvCell/);
});

test('doGet(?action=ping) returns JSON backendSchemaVersion and .gitignore blocks bun.lock', () => {
  const codeGs = readText('backend/Code.gs');
  const start = codeGs.indexOf('function doGet(e)');
  const end = codeGs.indexOf('\n\n// Write mutations acquire a script lock', start);
  assert.ok(start !== -1 && end > start, 'doGet(e) must exist in backend/Code.gs');
  const doGetSrc = codeGs.slice(start, end);

  let outText = '';
  let outMime = '';
  const sandbox = {
    BACKEND_SCHEMA_VERSION: '2026.12.26-schema-clean-v4',
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt: string) => ({
        setMimeType: (m: string) => {
          outText = txt;
          outMime = m;
          return { text: txt, mimeType: m };
        },
      }),
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createHtmlOutputFromFile: () => { throw new Error('no html'); },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(doGetSrc, sandbox);
  vm.runInContext('doGet({ parameter: { action: "ping" } })', sandbox);
  const parsed = JSON.parse(outText);
  assert.equal(outMime, 'application/json');
  assert.equal(parsed.success, true);
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.backendSchemaVersion, '2026.12.26-schema-clean-v4');

  const gitignore = readText('.gitignore');
  assert.match(gitignore, /^bun\.lock$/m, '.gitignore must ignore auto-generated bun.lock');
});

