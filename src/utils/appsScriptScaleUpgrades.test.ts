import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeLiveSubmitJitterMs,
  computeBusyRetryWithJitterMs,
} from './offlineDraftQueue';
import {
  isBookOrderAddressLocked,
  summarizeMonthlyBookDispatch,
  buildMonthlyBookDispatchReportCsv,
} from './bookShipping';
import { canUserPerformAction } from './rbac';

test('computeLiveSubmitJitterMs bounds jitter safely and spreads values deterministically', () => {
  assert.equal(computeLiveSubmitJitterMs(5000, () => 0), 0);
  assert.equal(computeLiveSubmitJitterMs(5000, () => 0.5), 2500);
  assert.equal(computeLiveSubmitJitterMs(5000, () => 1.5), 5000);
  assert.equal(computeLiveSubmitJitterMs(99999, () => 1), 11999);
  assert.equal(computeLiveSubmitJitterMs(0, () => 0.5), 0);
});

test('computeBusyRetryWithJitterMs respects retryAfterMs and caps backoff at 15s', () => {
  assert.equal(computeBusyRetryWithJitterMs(800, 0, () => 0), 900);
  assert.equal(computeBusyRetryWithJitterMs(800, 2500, () => 0.5), 3100);
  assert.equal(computeBusyRetryWithJitterMs(20000, 20000, () => 0.9), 15000);
});

test('isBookOrderAddressLocked locks address edits once packed or dispatched', () => {
  assert.equal(isBookOrderAddressLocked('PENDING'), false);
  assert.equal(isBookOrderAddressLocked('APPROVED'), false);
  assert.equal(isBookOrderAddressLocked('PACKED'), true);
  assert.equal(isBookOrderAddressLocked('SHIPPED'), true);
  assert.equal(isBookOrderAddressLocked('IN_TRANSIT'), true);
  assert.equal(isBookOrderAddressLocked('DELIVERED'), true);
  assert.equal(isBookOrderAddressLocked('RTO'), true);
  assert.equal(isBookOrderAddressLocked('REFUNDED'), true);
});

test('summarizeMonthlyBookDispatch and buildMonthlyBookDispatchReportCsv compute totals and escape formulas', () => {
  const orders = [
    {
      OrderID: 'BK-1',
      CreatedAt: '2026-12-10T10:00:00Z',
      UserName: '=SUM(A1:A2)',
      UserMobile: '9876543210',
      BookTitle: 'Pitman Volume 1',
      FormatChosen: 'physical',
      AmountPaid: 350,
      PaymentRef: 'UTR123456',
      Status: 'SHIPPED',
      CourierPartner: 'India Post',
      TrackingNumber: 'EE123456789IN',
      City: 'Patna',
      Pincode: '800001',
    },
    {
      OrderID: 'BK-2',
      CreatedAt: '2026-12-12T10:00:00Z',
      UserName: 'Priya',
      BookTitle: 'Speed Dictation Book',
      FormatChosen: 'combo',
      AmountPaid: 500,
      Status: 'RTO',
    },
    {
      OrderID: 'BK-3',
      CreatedAt: '2026-11-28T10:00:00Z',
      UserName: 'Old Month',
      BookTitle: 'Ignored',
      FormatChosen: 'physical',
      AmountPaid: 200,
      Status: 'DELIVERED',
    },
  ];

  const summary = summarizeMonthlyBookDispatch(orders, '2026-12');
  assert.equal(summary.totalOrders, 2);
  assert.equal(summary.physicalOrders, 2);
  assert.equal(summary.shippedCount, 1);
  assert.equal(summary.rtoCount, 1);
  assert.equal(summary.totalRevenueInr, 850);

  const csv = buildMonthlyBookDispatchReportCsv(orders, '2026-12');
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'), 'Formula injection characters must be neutralized in CSV');
  assert.ok(csv.includes('SUMMARY (2026-12)'));
  assert.ok(!csv.includes('Old Month'), 'Other months must be excluded from month-filtered dispatch CSV');
});

test('vite.config.ts splits monolith bundle into focused per-feature chunks', () => {
  const viteCfg = fs.readFileSync('vite.config.ts', 'utf8');
  for (const chunk of ['chunk-admin', 'chunk-api', 'chunk-auth', 'chunk-dashboard', 'chunk-cbt', 'chunk-media', 'chunk-typing', 'chunk-video', 'chunk-books']) {
    assert.ok(viteCfg.includes(`'${chunk}'`), `vite.config.ts must emit ${chunk}`);
  }
  assert.ok(!viteCfg.includes("return 'chunk-app'"), 'Single 4.6MB chunk-app monolith must be split');
});

test('backend/Code.gs implements pure Apps Script scaling safeguards without schema changes', () => {
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /var OTP_EMAIL_RESERVE_QUOTA_ = 35;/);
  assert.match(gas, /criticalReserve:\s*35/);
  assert.match(gas, /function checkGasActionRateLimit_\(/);
  assert.match(gas, /function getArchiveSheetForTab_\(/);
  assert.match(gas, /ARCHIVE_SPREADSHEET_ID/);
  assert.match(gas, /function generateNextBookInvoiceNo_\(/);
  assert.match(gas, /function isBookOrderAddressLockedServer_\(/);
  assert.match(gas, /function runMasterClockDispatcher\(\)/);
  assert.match(gas, /function installMasterClockTrigger\(\)/);
  assert.ok(gas.includes("getSheetData('BOOK_ORDERS') || []") && gas.includes('existingOrderId'), 'Fee submit must cross-check BOOK_ORDERS for duplicate UTR');
  assert.ok(gas.includes("getSheetData('FEE_LEDGER') || []") && gas.includes('existingReceiptNo'), 'Book order submit must cross-check FEE_LEDGER for duplicate UTR');
  assert.match(gas, /var BACKEND_SCHEMA_VERSION = '2026\.12\.26-schema-clean-v4';/);
  assert.match(gas, /'RefundNote', 'InvoiceNo'/);
  assert.match(gas, /function findSheetRowByExactKey_\(/);
  assert.match(gas, /function readSheetTailMatrix_\(/);
  assert.match(gas, /function getCachedRowCountFast_\(/);
  assert.match(gas, /function pruneOldResolvedShorthandPadMedia_\(/);
  assert.match(gas, /existing\.getLastRow\(\) >= 40000/);
  assert.match(gas, /var activeOnly = payload\.activeOnly !== false;/);
});

test('packing slip and dispatch CSV include persisted InvoiceNo when present', async () => {
  const { buildCourierPackingSlipHtml } = await import('./bookShipping');
  const html = buildCourierPackingSlipHtml({
    OrderID: 'BK-99',
    InvoiceNo: 'RP-2026-0042',
    BookTitle: 'Dictation Master',
    UserName: 'Rohan',
    AmountPaid: 400,
  });
  assert.ok(html.includes('RP-2026-0042'), 'Packing slip must display persisted InvoiceNo');
  const csv = buildMonthlyBookDispatchReportCsv([
    {
      OrderID: 'BK-99',
      InvoiceNo: 'RP-2026-0042',
      CreatedAt: '2026-12-26T10:00:00Z',
      UserName: 'Rohan',
      BookTitle: 'Dictation Master',
      FormatChosen: 'physical',
      AmountPaid: 400,
      Status: 'SHIPPED',
    },
  ], '2026-12');
  assert.ok(csv.includes('"InvoiceNo"'));
  assert.ok(csv.includes('"RP-2026-0042"'));
});

test('findSheetRowByExactKey_, readSheetTailMatrix_, and pruneOldResolvedShorthandPadMedia_ execute cleanly', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function findSheetRowByExactKey_(');
  const helpersCode = gas.slice(start);

  const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
  const recentDate = new Date(Date.now() - 5 * 86400000).toISOString();
  const padRows: unknown[][] = [
    ['PadID', 'ReviewStatus', 'ImageDataOrUrl', 'ReviewedAt', 'SubmittedAt'],
    ['P-1', 'PENDING', 'https://drive.google.com/file/d/12345678901234567890/view', '', oldDate],
    ['P-2', 'APPROVED', 'https://drive.google.com/file/d/abcdefghijklmnopqrst/view', oldDate, oldDate],
    ['P-3', 'APPROVED', 'https://drive.google.com/file/d/zzzzzzzzzzzzzzzzzzzz/view', recentDate, recentDate],
  ];
  const trashedIds: string[] = [];
  const writtenCells: Array<{ r: number; c: number; v: unknown }> = [];
  const mockPadSheet = {
    getLastRow: () => padRows.length,
    getLastColumn: () => padRows[0].length,
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => padRows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
      setValue: (v: unknown) => {
        padRows[row - 1][col - 1] = v;
        writtenCells.push({ r: row, c: col, v });
      },
    }),
  };

  const sandbox = {
    DbConnectionManager: { getSheet: () => mockPadSheet },
    CacheService: { getScriptCache: () => null },
    DriveApp: { getFileById: (id: string) => ({ setTrashed: (t: boolean) => { if (t) trashedIds.push(id); } }) },
    invalidateSheetCache: () => {},
  };
  vm.runInNewContext(helpersCode, sandbox);
  const ctx = sandbox as unknown as {
    findSheetRowByExactKey_: (s: typeof mockPadSheet, c: number, v: string) => number;
    readSheetTailMatrix_: (s: typeof mockPadSheet, n: number) => unknown[][];
    pruneOldResolvedShorthandPadMedia_: (d: number) => number;
  };

  assert.equal(ctx.findSheetRowByExactKey_(mockPadSheet, 1, 'P-2'), 3);
  assert.equal(ctx.findSheetRowByExactKey_(mockPadSheet, 1, 'MISSING'), -1);
  const tail = ctx.readSheetTailMatrix_(mockPadSheet, 2);
  assert.equal(tail.length, 3);
  assert.equal(tail[0][0], 'PadID');
  assert.equal(tail[1][0], 'P-2');
  assert.equal(tail[2][0], 'P-3');

  const cleaned = ctx.pruneOldResolvedShorthandPadMedia_(90);
  assert.equal(cleaned, 1);
  assert.deepEqual(trashedIds, ['abcdefghijklmnopqrst']);
  assert.equal(padRows[1][2], 'https://drive.google.com/file/d/12345678901234567890/view', 'PENDING upload must never be deleted');
  assert.equal(padRows[2][2], '[Cleaned after 90d]');
  assert.equal(padRows[3][2], 'https://drive.google.com/file/d/zzzzzzzzzzzzzzzzzzzz/view', 'Recent approved upload must remain');
});

test('pruneOldResolvedShorthandPadMedia_ ignores non-Google URLs matching /d/ or ?id=', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function pruneOldResolvedShorthandPadMedia_(');
  const fnCode = gas.slice(start);

  const oldDate = new Date(Date.now() - 120 * 86400000).toISOString();
  const padRows: unknown[][] = [
    ['PadID', 'ReviewStatus', 'ImageDataOrUrl', 'ReviewedAt', 'SubmittedAt'],
    ['P-EXT', 'APPROVED', 'https://cdn.example.com/item?id=12345678901234567890', oldDate, oldDate],
    ['P-DOCS', 'REVIEWED', 'https://docs.google.com/uc?id=abcdefghijklmnopqrst', oldDate, oldDate],
  ];
  const trashedIds: string[] = [];
  const mockSheet = {
    getLastRow: () => padRows.length,
    getLastColumn: () => padRows[0].length,
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => padRows.slice(row - 1, row - 1 + numRows).map((r) => r.slice(col - 1, col - 1 + numCols)),
      setValue: (v: unknown) => {
        padRows[row - 1][col - 1] = v;
      },
    }),
  };
  const sandbox = {
    DbConnectionManager: { getSheet: () => mockSheet },
    DriveApp: { getFileById: (id: string) => ({ setTrashed: (t: boolean) => { if (t) trashedIds.push(id); } }) },
    invalidateSheetCache: () => {},
  };
  vm.runInNewContext(fnCode, sandbox);
  const ctx = sandbox as unknown as { pruneOldResolvedShorthandPadMedia_: (d: number) => number };
  assert.equal(ctx.pruneOldResolvedShorthandPadMedia_(90), 2);
  assert.deepEqual(trashedIds, ['abcdefghijklmnopqrst']);
});

test('generateNextBookInvoiceNo_ increments atomically via PropertiesService even when SETTINGS cache is stale', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function generateNextBookInvoiceNo_(');
  const end = gas.indexOf('function runMasterClockDispatcher(');
  const fnCode = gas.slice(start, end);

  const year = String(new Date().getFullYear());
  const propStore: Record<string, string> = {};
  const settingsMirrors: Array<Record<string, string>> = [];
  const sandbox = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propStore[k] ?? null,
        setProperty: (k: string, v: string) => { propStore[k] = v; },
      }),
    },
    getSheetData: () => [{ Key: 'BOOK_INVOICE_COUNTER_' + year, Value: '5' }],
    upsertSettingsScalarMap: (m: Record<string, string>) => { settingsMirrors.push(m); },
  };
  vm.runInNewContext(fnCode, sandbox);
  const ctx = sandbox as unknown as { generateNextBookInvoiceNo_: () => string };
  assert.equal(ctx.generateNextBookInvoiceNo_(), `RP-${year}-0006`);
  assert.equal(ctx.generateNextBookInvoiceNo_(), `RP-${year}-0007`);
  assert.equal(propStore['BOOK_INVOICE_COUNTER_' + year], '7');
  assert.equal(settingsMirrors.length, 2);
});

test('periodic report emails sanitize portalUrl and return skippedInactive; caching and dead-code cleanup are intact', () => {
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /var safePortalUrl = \/\^https\?:\\\/\\\/\/i\.test\(rawPortalUrl\)/);
  assert.match(gas, /skippedInactive: skippedInactive,/);
  assert.match(gas, /skipped inactive: ' \+ skippedInactive/);
  assert.match(gas, /RP_FEE_CONFIG_V1_/);
  assert.match(gas, /RP_BOOK_COUPONS_PUB_V1_/);

  const bootTheme = fs.readFileSync('public/boot-theme.js', 'utf8');
  assert.match(bootTheme, /if \(deferredLink\.sheet\)/);
  assert.match(bootTheme, /setTimeout\(activateDeferredLinks, 1000\)/);

  const apiCore = fs.readFileSync('src/features/apiAndCore.js', 'utf8');
  assert.ok(!apiCore.includes('getStudentWishlist'), 'Dead getStudentWishlist action must be removed from apiAndCore.js');
  assert.match(apiCore, /SHORT_READ_CACHE_TTL_MS = 120000;/);
  assert.match(apiCore, /getBookCoupons: true,/);
  assert.match(apiCore, /getSheetHealthStats: true,/);
  assert.match(apiCore, /getPeriodicEmailSettings: true,/);
  assert.match(apiCore, /getShiftHandoverNotes: true,/);

  const serverTs = fs.readFileSync('server.ts', 'utf8');
  assert.ok(!serverTs.includes('getStudentWishlist'), 'Dead getStudentWishlist entry must be removed from server.ts');

  const cbtHtml = fs.readFileSync('src/templates/views/cbttest.html', 'utf8');
  assert.match(cbtHtml, /rp-cbt-ssc-emblem" decoding="async"/);
});

test('parseAdminPermissionSubtabsServer_ & checkAdminActionPermission_ handle batch-only scopes, aliases, mixed tokens, and NONE', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const reqStart = gas.indexOf('var ADMIN_ACTION_REQUIRED_PERMS_');
  const fnStart = gas.indexOf('function parseAdminPermissionSubtabsServer_(');
  const fnEnd = gas.indexOf('function reserveEmailQuotaBuffer_(');
  assert.ok(reqStart !== -1 && fnStart !== -1 && fnEnd > fnStart);
  const snippet = gas.slice(reqStart, fnEnd);
  const sandbox: Record<string, unknown> = {
    getAllUsersIndexed: () => [],
    getSheetData: () => [],
  };
  vm.runInNewContext(snippet, sandbox);
  const parse = sandbox.parseAdminPermissionSubtabsServer_ as (raw: string) => Record<string, boolean>;
  const check = sandbox.checkAdminActionPermission_ as (action: string, role: string, perms: string) => { allowed: boolean; message?: string };

  assert.equal(parse('MAT_BATCHES=Alpha,Beta').__ALL__, true);
  assert.equal(parse('TYPES=steno;BATCHES=Alpha').__ALL__, true);
  assert.equal(Object.keys(parse('NONE')).length, 0);
  assert.equal(parse('outlines;MAT_BATCHES=Alpha')['outline-replies'], true);
  assert.equal(parse('upload;fees').content, true);

  assert.equal(check('getAdminData', 'admin', 'MAT_BATCHES=Alpha').allowed, true);
  assert.equal(check('resolveOutlineRequest', 'admin', 'outlines').allowed, true);
  assert.equal(check('resolveOutlineRequest', 'admin', 'feedback-admin').allowed, true);
  assert.equal(check('saveFeeConfig', 'admin', 'fees;MAT_BATCHES=Alpha').allowed, true);
  assert.equal(check('saveFeeConfig', 'admin', 'books').allowed, false);
  assert.equal(check('uploadMaterial', 'admin', 'NONE').allowed, false);
});

test('canUserPerformAction grants batch monitors resolveOutlineRequest while keeping students and guests blocked', () => {
  assert.equal(canUserPerformAction({ userId: 'G1', role: 'guest' }, 'resolveOutlineRequest'), false);
  assert.equal(canUserPerformAction({ userId: 'S1', role: 'user' }, 'resolveOutlineRequest'), false);
  assert.equal(canUserPerformAction({ userId: 'M1', role: 'user', isBatchMonitor: true }, 'resolveOutlineRequest'), true);
  assert.equal(
    canUserPerformAction({ userId: 'M2', role: 'member', preferences: { isBatchMonitor: true } }, 'replyWordOutlineRequest'),
    true
  );
  assert.equal(canUserPerformAction({ userId: 'A1', role: 'admin' }, 'resolveOutlineRequest'), true);
  assert.equal(canUserPerformAction({ userId: 'SA1', role: 'superadmin' }, 'resolveOutlineRequest'), true);
});

test('multi-role server write-IDOR hardening, optional auth context, refund conflict guard, and cache isolation', () => {
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /var SELF_WRITE_OR_OWN_READ_ACTIONS = \{/);
  assert.match(gas, /'updateProfile': true/);
  assert.match(gas, /'getDashboardData': true/);
  assert.match(gas, /if \(SELF_WRITE_OR_OWN_READ_ACTIONS\[action\]\) \{\s*payload\.userId = checkUid;/);
  assert.match(gas, /OPTIONAL_AUTH_ACTIONS\s*=\s*\{\s*'getDriveFileBase64':\s*true,\s*'getMaterials':\s*true,\s*'getHelpContacts':\s*true,\s*'getLiveClasses':\s*true\s*\}/);
  assert.match(gas, /You cannot approve or reject a refund for your own book order/);
  assert.match(gas, /MASTER_DAILY_REPORTS_YMD/);
  assert.match(gas, /RP_SHEET_HEALTH_V1_/);
  assert.match(gas, /RP_HELP_CONTACTS_GUEST_V1_/);
  assert.match(gas, /RP_LIVE_CLASSES_GUEST_V1_/);

  const serverTs = fs.readFileSync('server.ts', 'utf8');
  assert.ok(!/GAS_PUBLIC_CACHE_TTL_MS[\s\S]*?\}\s*=\s*\{[^}]*getHelpContacts/.test(serverTs), 'getHelpContacts must not sit in public guest-shared cache');
  assert.match(serverTs, /GAS_USER_CACHE_TTL_MS[\s\S]*?getHelpContacts:\s*\{\s*ttlMs:\s*\d+/);
  assert.match(serverTs, /GAS_USER_CACHE_TTL_MS[\s\S]*?getSheetHealthStats:\s*\{\s*ttlMs:\s*\d+/);

  const apiCore = fs.readFileSync('src/features/apiAndCore.js', 'utf8');
  assert.match(apiCore, /getLiveClasses: true,/);
  assert.match(apiCore, /clean\.__ctxUid\s*=/);
  assert.match(apiCore, /clean\.__ctxRole\s*=/);

  const enh = fs.readFileSync('src/utils/studentEnhancements2026.js', 'utf8');
  assert.match(enh, /document\.hidden \|\| !typingAmbCtx \|\| !typingAmbGain \|\| typingAmbCtx\.state === 'suspended'/);
  assert.match(enh, /_rpTypingAmbVisBound/);
});

test('universal media hosting compatibility: CSP https iframes, desktop PDF viewer fallback, social embeds, Drive range audio, Dropbox raw relay, and shift log overflow guard', () => {
  const indexHtml = fs.readFileSync('index.html', 'utf8');
  assert.match(indexHtml, /frame-src 'self' blob: data: https:/);
  const serverTs = fs.readFileSync('server.ts', 'utf8');
  assert.match(serverTs, /frame-src 'self' blob: data: https:/);

  const mediaJs = fs.readFileSync('src/features/mediaAndDictation.js', 'utf8');
  assert.match(mediaJs, /const isRefVideoFacebook =/);
  assert.match(mediaJs, /const isRefVideoVimeo =/);
  assert.match(mediaJs, /embedCand\.altUrl \? embedCand\.altUrl : directFitUrl/);
  assert.match(mediaJs, /res && res\.tooLargeForRelay && res\.supportsRangeChunks/);

  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  assert.match(gas, /normalizedRaw\.indexOf\('dropbox\.com\/'\) !== -1/);

  const adminJs = fs.readFileSync('src/features/adminPanel.js', 'utf8');
  assert.match(adminJs, /<div style="overflow-x:auto; width:100%;"><table style="width:100%; border-collapse:collapse; font-size:11\.5px; font-variant-numeric:tabular-nums; min-width:460px;">/);
  assert.match(adminJs, /<span style="color:var\(--secondary\);">\$\{escapeHtml\(name\)\}<\/span>/);
});

test('pre-live safeguards: login rate-limit isolates distinct accounts/devices, signup checks mobile collision, and interval timers clean up prior handles', async () => {
  const vm = await import('node:vm');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');
  const start = gas.indexOf('function checkGasActionRateLimit_(');
  const end = gas.indexOf('function getArchiveSheetForTab_(');
  assert.ok(start !== -1 && end > start);

  const memCache: Record<string, string> = {};
  const sandbox: Record<string, unknown> = {
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => memCache[k] ?? null,
        put: (k: string, v: string) => { memCache[k] = v; },
      }),
    },
  };
  vm.runInNewContext(gas.slice(start, end), sandbox);
  const checkRl = sandbox.checkGasActionRateLimit_ as (a: string, u: string, p: Record<string, unknown>) => { limited: boolean };

  // Simulate 25 distinct students logging in simultaneously from GitHub Pages (no userId, no _clientIp)
  for (let i = 1; i <= 25; i++) {
    const res = checkRl('login', '', { identifier: `student${i}@example.com`, deviceId: `dev_${i}` });
    assert.equal(res.limited, false, `Distinct student ${i} must never collide onto a shared anon login bucket`);
  }

  // Same single caller hammering login 21 times within a minute must still be limited on call #21
  for (let j = 1; j <= 20; j++) {
    assert.equal(checkRl('login', '', { identifier: 'spammer@example.com' }).limited, false);
  }
  assert.equal(checkRl('login', '', { identifier: 'spammer@example.com' }).limited, true);

  assert.match(gas, /An account with this mobile number was just activated\./);

  const mediaJs = fs.readFileSync('src/features/mediaAndDictation.js', 'utf8');
  assert.match(mediaJs, /if \(universalAudioTimeSyncInterval\) \{\s*clearInterval\(universalAudioTimeSyncInterval\);\s*universalAudioTimeSyncInterval = null;\s*\}/);
  assert.match(mediaJs, /if \(document\.hidden \|\| \(typeof getActiveViewName === 'function' && getActiveViewName\(\) !== 'learningtyping'\)\)/);

  const cbtJs = fs.readFileSync('src/features/cbtArena.js', 'utf8');
  assert.match(cbtJs, /if \(portalState\.cbtTimerInterval\) \{\s*clearInterval\(portalState\.cbtTimerInterval\);\s*portalState\.cbtTimerInterval = null;\s*\}/);
});

test('signup, OTP verify, and login execute end-to-end without ReferenceError (fixes requiresBulkMobileVer crash)', async () => {
  const vm = await import('node:vm');
  const crypto = await import('node:crypto');
  const gas = fs.readFileSync('backend/Code.gs', 'utf8');

  assert.ok(!gas.includes('requiresBulkMobileVer'), 'undeclared requiresBulkMobileVer must not exist in Code.gs');
  assert.ok(!gas.includes('getBatchMonitorsMap('), 'undeclared getBatchMonitorsMap must not exist in Code.gs');

  const extractFn = (sig: string) => {
    const start = gas.indexOf(sig);
    assert.ok(start !== -1, `missing ${sig}`);
    let depth = 0;
    let started = false;
    let end = start;
    for (let i = start; i < gas.length; i++) {
      if (gas[i] === '{') { depth++; started = true; }
      else if (gas[i] === '}') {
        depth--;
        if (started && depth === 0) { end = i + 1; break; }
      }
    }
    return gas.slice(start, end);
  };

  const memCache = new Map<string, string>();
  let cacheAvailable = true;
  const usersTable: Array<Record<string, unknown>> = [];
  let sentOtp = '';
  const fakeCache = {
    get: (k: string) => memCache.get(k) ?? null,
    put: (k: string, v: string) => { memCache.set(k, String(v)); },
    putAll: (obj: Record<string, string>) => {
      for (const [k, v] of Object.entries(obj)) memCache.set(k, String(v));
    },
    remove: (k: string) => { memCache.delete(k); },
    removeAll: (keys: string[]) => { keys.forEach((k) => memCache.delete(k)); },
  };
  const fakeSheet = { getLastRow: () => usersTable.length + 1, getRange: () => ({ setValue: () => {} }) };

  const sandbox: Record<string, unknown> = {
    Date, Math, String, Number, Boolean, Object, Array, JSON, RegExp, parseInt, isNaN,
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: () => '27 Dec 2026, 12:00:00 PM',
    },
    SpreadsheetApp: { flush: () => {} },
    DbConnectionManager: {
      getCache: () => (cacheAvailable ? fakeCache : null),
      getSpreadsheetCacheTag: () => 'TAG',
      getTimeZone: () => 'Asia/Kolkata',
      markDirty: () => {},
    },
    preloadCachedSheetsBatch_: () => {},
    getSheetData: (name: string) => (name === 'USERS' ? usersTable : []),
    getOrCreateSheet: () => fakeSheet,
    invalidateSheetCache: () => {},
    cachePutChunked: () => {},
    setRowNamedColumns: (_sh: unknown, _name: string, rowIdx: number, vals: Record<string, unknown>) => {
      const target = usersTable[rowIdx - 2];
      if (target) Object.assign(target, vals);
    },
    syncUserReadableColumns: (_sh: unknown, rowIdx: number, _u: unknown, prefs: Record<string, unknown>, _skip: boolean, extra?: Record<string, unknown>) => {
      const target = usersTable[rowIdx - 2];
      if (target) {
        if (prefs.emailVerified === true) target.EmailVerified = 'Yes';
        if (prefs.mobileVerified === true) target.MobileVerified = 'Yes';
        if (extra) Object.assign(target, extra);
      }
    },
    appendUserRowClean: (_sh: unknown, obj: Record<string, unknown>, prefs: Record<string, unknown>) => {
      usersTable.push({
        ...obj,
        EmailVerified: prefs.emailVerified ? 'Yes' : 'No',
        MobileVerified: prefs.mobileVerified ? 'Yes' : 'No',
      });
    },
    readUserSettingsFromRow: (u: Record<string, unknown>) => ({
      emailVerified: u.EmailVerified === 'Yes',
      mobileVerified: u.MobileVerified === 'Yes',
    }),
    enforceBatchValidityAutoFreeTierForRow: (u: Record<string, unknown>) => ({ switched: false, batch: u.Batch || 'RP-Trail' }),
    normalizeUserBatchesWithFreeTier: (b: unknown) => String(b || 'RP-Trail'),
    isPrimarySuperadminEmail: () => false,
    isValidMobile: (m: string) => /^[0-9]{10}$/.test(String(m || '').trim()),
    isValidPassword: (p: string) => String(p || '').trim().length >= 8,
    sanitizeInput: (s: string) => String(s || '').trim(),
    escapeTelegramHtml: (s: string) => String(s || ''),
    computeSha256Hex: (s: string) => crypto.createHash('sha256').update(String(s)).digest('hex'),
    isHashedPassword: (s: string) => String(s || '').startsWith('sha256$'),
    generateSecureSixDigitOtp_: () => '482913',
    sendPortalEmailNotification: (_to: string, _subj: string, body: string) => {
      const m = String(body).match(/(\d{6})/);
      if (m) sentOtp = m[1];
      return true;
    },
    enqueueAsyncQueueJob_: () => ({ queued: true }),
    enqueuePostLockTask_: () => {},
    handleLogActivity: () => {},
    incrementFastTotalVisitsCount: () => {},
  };

  vm.runInNewContext([
    extractFn('function hashPasswordWithSalt('),
    extractFn('function verifyUserPassword('),
    extractFn('function timingSafeEqualStr_('),
    extractFn('function handleSignup('),
    extractFn('function handleVerifyMfaOtp('),
    extractFn('function handleLogin('),
  ].join('\n\n'), sandbox);

  const handleSignup = sandbox.handleSignup as (p: Record<string, unknown>) => Record<string, unknown>;
  const handleVerifyMfaOtp = sandbox.handleVerifyMfaOtp as (p: Record<string, unknown>) => Record<string, unknown>;
  const handleLogin = sandbox.handleLogin as (p: Record<string, unknown>) => Record<string, unknown>;

  // 1. Reject malformed email on server
  const badEmailRes = handleSignup({ name: 'Ravi', email: 'not-an-email', mobile: '9876543210', password: 'password123' });
  assert.equal(badEmailRes.success, false);

  // 2. Fail cleanly when CacheService is unavailable (never email an unverifiable OTP)
  cacheAvailable = false;
  const noCacheRes = handleSignup({ name: 'Ravi', email: 'ravi@example.com', mobile: '9876543210', password: 'password123' });
  assert.equal(noCacheRes.success, false);
  cacheAvailable = true;

  // 3. Successful signup -> OTP verify -> automatic login
  const signupRes = handleSignup({ name: 'Ravi Kumar', email: 'ravi@example.com', mobile: '9876543210', password: 'password123', termsAccepted: true });
  assert.equal(signupRes.success, true);
  assert.equal(sentOtp, '482913');

  const wrongOtpRes = handleVerifyMfaOtp({ userId: signupRes.userId, identifier: 'ravi@example.com', code: '000000' });
  assert.equal(wrongOtpRes.success, false);

  const verifyRes = handleVerifyMfaOtp({ userId: signupRes.userId, identifier: 'ravi@example.com', code: '482913', deviceId: 'dev_1' });
  assert.equal(verifyRes.success, true, `Expected verify+login success, got: ${JSON.stringify(verifyRes)}`);
  assert.equal(verifyRes.verified, true);
  assert.equal(verifyRes.emailVerified, true);
  assert.equal(verifyRes.mobileOtpRequired, false);
  assert.ok(String(verifyRes.sessionToken || '').startsWith('SESS-'));

  // 4. Subsequent direct login with email AND mobile succeeds cleanly
  const loginByEmail = handleLogin({ identifier: 'ravi@example.com', password: 'password123', deviceId: 'dev_2' });
  assert.equal(loginByEmail.success, true, `Expected login success, got: ${JSON.stringify(loginByEmail)}`);
  assert.equal(loginByEmail.mobileOtpRequired, false);
  assert.ok(String(loginByEmail.sessionToken || '').startsWith('SESS-'));

  const loginByMobile = handleLogin({ identifier: '9876543210', password: 'password123', deviceId: 'dev_3' });
  assert.equal(loginByMobile.success, true);
  assert.ok(String(loginByMobile.sessionToken || '').startsWith('SESS-'));
});

test('backend/Code.gs has zero undeclared identifiers (AST scope check)', async () => {
  const acorn = await import('acorn');
  const code = fs.readFileSync('backend/Code.gs', 'utf8');
  const ast = acorn.parse(code, { ecmaVersion: 2020, sourceType: 'script', locations: true }) as unknown as {
    body: Array<Record<string, unknown>>;
  };

  const globals = new Set([
    'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'Math', 'JSON', 'RegExp',
    'Error', 'TypeError', 'RangeError', 'SyntaxError', 'parseInt', 'parseFloat', 'isNaN',
    'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI',
    'escape', 'unescape', 'arguments', 'NaN', 'Infinity', 'undefined', 'globalThis',
    'Map', 'Set', 'Promise', 'Uint8Array', 'ArrayBuffer', 'Symbol', 'Function',
    'Utilities', 'SpreadsheetApp', 'CacheService', 'LockService', 'PropertiesService',
    'MailApp', 'DriveApp', 'UrlFetchApp', 'HtmlService', 'ContentService', 'ScriptApp',
    'Session', 'Logger', 'console', 'Drive', 'GmailApp', 'CalendarApp', 'DocsServiceApp',
    'Charts', 'Maps', 'LanguageApp', 'XmlService', 'MimeType', 'Jdbc', 'FormApp',
    'SlidesApp', 'DocumentApp', 'GroupsApp', 'AdminDirectory', 'ContactsApp',
    'CardService', 'Browser', 'ScriptProperties', 'UserProperties', 'Docs', 'eval',
  ]);

  for (const s of ast.body) {
    if (s.type === 'FunctionDeclaration' && (s.id as { name?: string })?.name) {
      globals.add((s.id as { name: string }).name);
    }
    if (s.type === 'VariableDeclaration') {
      for (const d of (s.declarations as Array<{ id?: { type?: string; name?: string } }>)) {
        if (d.id?.type === 'Identifier' && d.id.name) globals.add(d.id.name);
      }
    }
  }

  const collectHoisted = (node: Record<string, unknown> | null, scope: Set<string>) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'VariableDeclaration' && node.kind === 'var') {
      for (const d of (node.declarations as Array<{ id?: { type?: string; name?: string } }>)) {
        if (d.id?.type === 'Identifier' && d.id.name) scope.add(d.id.name);
      }
    }
    if (node.type === 'FunctionDeclaration') {
      const id = node.id as { name?: string } | undefined;
      if (id?.name) scope.add(id.name);
      return;
    }
    if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return;
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => collectHoisted(c as Record<string, unknown>, scope));
      else if (v && typeof v === 'object' && (v as { type?: string }).type) {
        collectHoisted(v as Record<string, unknown>, scope);
      }
    }
  };

  const missing: string[] = [];
  const walk = (node: Record<string, unknown> | null, scopes: Array<Set<string>>, fnName: string) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
      const s = new Set<string>();
      const id = node.id as { type?: string; name?: string } | undefined;
      if (id?.type === 'Identifier' && id.name) s.add(id.name);
      for (const p of (node.params as Array<{ type?: string; name?: string; left?: { type?: string; name?: string } }>) || []) {
        if (p.type === 'Identifier' && p.name) s.add(p.name);
        else if (p.type === 'AssignmentPattern' && p.left?.type === 'Identifier' && p.left.name) s.add(p.left.name);
      }
      collectHoisted(node.body as Record<string, unknown>, s);
      walk(node.body as Record<string, unknown>, [...scopes, s], id?.name || fnName);
      return;
    }
    if (node.type === 'BlockStatement') {
      const bs = new Set<string>();
      for (const st of (node.body as Array<Record<string, unknown>>) || []) {
        if (st.type === 'VariableDeclaration' && st.kind !== 'var') {
          for (const d of (st.declarations as Array<{ id?: { type?: string; name?: string } }>)) {
            if (d.id?.type === 'Identifier' && d.id.name) bs.add(d.id.name);
          }
        }
      }
      const nextScopes = bs.size ? [...scopes, bs] : scopes;
      ((node.body as Array<Record<string, unknown>>) || []).forEach((st) => walk(st, nextScopes, fnName));
      return;
    }
    if (node.type === 'CatchClause') {
      const cs = new Set<string>();
      const param = node.param as { type?: string; name?: string } | undefined;
      if (param?.type === 'Identifier' && param.name) cs.add(param.name);
      walk(node.body as Record<string, unknown>, [...scopes, cs], fnName);
      return;
    }
    if (node.type === 'MemberExpression') {
      walk(node.object as Record<string, unknown>, scopes, fnName);
      if (node.computed) walk(node.property as Record<string, unknown>, scopes, fnName);
      return;
    }
    if (node.type === 'Property') {
      if (node.computed) walk(node.key as Record<string, unknown>, scopes, fnName);
      walk(node.value as Record<string, unknown>, scopes, fnName);
      return;
    }
    if (node.type === 'VariableDeclarator') {
      if (node.init) walk(node.init as Record<string, unknown>, scopes, fnName);
      return;
    }
    if (node.type === 'LabeledStatement') {
      walk(node.body as Record<string, unknown>, scopes, fnName);
      return;
    }
    if (node.type === 'BreakStatement' || node.type === 'ContinueStatement') return;
    if (node.type === 'Identifier') {
      const name = String(node.name || '');
      if (!scopes.some((sc) => sc.has(name))) {
        const line = (node.loc as { start?: { line?: number } })?.start?.line ?? 0;
        missing.push(`${line}: [${fnName}] ${name}`);
      }
      return;
    }
    for (const k of Object.keys(node)) {
      if (k === 'loc' || k === 'start' || k === 'end' || k === 'type') continue;
      const v = node[k];
      if (Array.isArray(v)) v.forEach((c) => walk(c as Record<string, unknown>, scopes, fnName));
      else if (v && typeof v === 'object' && (v as { type?: string }).type) {
        walk(v as Record<string, unknown>, scopes, fnName);
      }
    }
  };

  walk(ast as unknown as Record<string, unknown>, [globals], '<global>');
  assert.deepEqual(missing, [], `Undeclared identifiers found in backend/Code.gs:\n${missing.join('\n')}`);
});
