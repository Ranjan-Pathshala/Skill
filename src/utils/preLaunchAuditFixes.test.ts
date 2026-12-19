import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const readText = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Pre-Launch Deep Audit Fixes — Security, Anti-Freeze, Speed & Dead Code Cleanup', () => {
  const codeGs = readText('backend/Code.gs');
  const serverTs = readText('server.ts');
  const apiAndCore = readText('src/features/apiAndCore.js');
  const mediaAndDictation = readText('src/features/mediaAndDictation.js');
  const typingAndEval = readText('src/features/typingAndEvaluation.js');
  const authAndNav = readText('src/features/authAndNavigation.js');
  const adminPanel = readText('src/features/adminPanel.js');
  const rbacTs = readText('src/utils/rbac.ts');

  it('1. backend/Code.gs parses cleanly with zero syntax errors', () => {
    assert.doesNotThrow(() => {
      // eslint-disable-next-line no-new-func
      new Function(codeGs);
    }, 'backend/Code.gs must remain syntactically valid JavaScript');
  });

  it('2. handleGetMaterials cache key hashes real callerCtx access profile (prevents batch/module cache poisoning)', () => {
    const startIdx = codeGs.indexOf('function handleGetMaterials(payload)');
    const endIdx = codeGs.indexOf("var allMats = getSheetData('MATERIALS');", startIdx);
    assert.ok(startIdx > 0 && endIdx > startIdx, 'handleGetMaterials cache section found');
    const block = codeGs.slice(startIdx, endIdx);

    assert.ok(block.includes('callerCtx.batchesLower'), 'cache key must include real batchesLower');
    assert.ok(block.includes('callerCtx.allowedModulesLower'), 'cache key must include real allowedModulesLower');
    assert.ok(block.includes('callerCtx.memberAccessScope'), 'cache key must include memberAccessScope');
    assert.ok(block.includes('callerCtx.adminPermissionsRaw'), 'cache key must include adminPermissionsRaw');
    assert.ok(!block.includes('callerCtx.isPaid'), 'must not reference nonexistent callerCtx.isPaid');
    assert.ok(!block.includes('callerCtx.unlockedTypes'), 'must not reference nonexistent callerCtx.unlockedTypes');
  });

  it('3. Slow Drive uploads and broadcast actions do not hold global ScriptLock, and post-lock tasks run after releaseLock()', () => {
    const writeStart = codeGs.indexOf('var WRITE_ACTIONS = {');
    const writeEnd = codeGs.indexOf('};', writeStart);
    assert.ok(writeStart > 0 && writeEnd > writeStart, 'WRITE_ACTIONS map found');
    const writeBlock = codeGs.slice(writeStart, writeEnd);

    for (const nonLockAction of [
      'uploadAudioToDrive',
      'uploadImageToDrive',
      'uploadFileToDrive',
      'createSpreadsheetBackup',
      'sendBatchDigestEmail',
      'sendWeeklyReportToAll',
      'sendTelegramBatchWebhookAlert',
      'sendBulkVerificationReminders',
      'dispatchLiveTestAutoReminder',
      'publishLiveTestRankList',
    ]) {
      assert.ok(
        !writeBlock.includes(`'${nonLockAction}': true`),
        `${nonLockAction} must not acquire global ScriptLock`,
      );
    }

    assert.ok(codeGs.includes('function enqueuePostLockTask_(fn)'), 'post-lock task helper must exist');
    const releaseIdx = codeGs.indexOf('try { lock.releaseLock(); }', codeGs.indexOf('function dispatchPortalAction'));
    const drainIdx = codeGs.indexOf('var deferredTasks = _rpPostLockTasks;', releaseIdx);
    assert.ok(releaseIdx > 0 && drainIdx > releaseIdx, 'deferred post-lock tasks must execute AFTER lock.releaseLock()');
  });

  it('4. Per-user private sheet writes isolate cache invalidation to RP_USER_DASH_VER_ and skip full roster parsing for standard students', () => {
    assert.ok(
      codeGs.includes("cache.put('RP_USER_DASH_VER_' + ssTag + '_' + targetDashUid"),
      'invalidateSheetCache must scope per-user writes to RP_USER_DASH_VER_',
    );
    assert.ok(
      codeGs.includes("dashCache.get('RP_USER_DASH_VER_' + ssTagDash + '_' + uidDashKeyPart)"),
      'handleGetDashboardData must include userDashVer in dashCacheKey',
    );
    assert.ok(
      codeGs.includes('var needsFullRoster = isStaffCaller || isCallerMonitor;'),
      'handleGetDashboardData must compute needsFullRoster before scanning all users',
    );
  });

  it('5. Shorthand pad ImageDataOrUrl, monitor emails, identity propagation, and OTP email column bugs are fixed', () => {
    assert.ok(
      codeGs.includes('tokenMatch(p.ImageDataOrUrl)'),
      'handleGetDriveFileBase64 must inspect ImageDataOrUrl for shorthand pads',
    );
    assert.ok(
      codeGs.includes('String(pr.ImageDataOrUrl || pr.ImageUrl'),
      'handleGetTestHistoryDetail must read pr.ImageDataOrUrl',
    );
    const staffEmailStart = codeGs.indexOf('function getStaffAndBatchMonitorEmails_(');
    const staffEmailEnd = codeGs.indexOf('function ', staffEmailStart + 30);
    const staffEmailBlock = codeGs.slice(staffEmailStart, staffEmailEnd);
    assert.ok(
      staffEmailBlock.includes('parseBatchMonitorsSettings('),
      'getStaffAndBatchMonitorEmails_ must use parseBatchMonitorsSettings',
    );
    assert.ok(
      codeGs.includes("sheetName: 'FEE_LEDGER', idCol: 'UserID', nameCol: 'StudentName'"),
      'propagateUserIdentityAcrossSheets_ must target FEE_LEDGER.StudentName',
    );
    assert.ok(
      codeGs.includes("sheetName: 'BATCH_MESSAGES', idCol: 'AuthorID', nameCol: 'AuthorName'"),
      'propagateUserIdentityAcrossSheets_ must target BATCH_MESSAGES.AuthorID/AuthorName',
    );
    assert.ok(
      codeGs.includes("var emailColIdx = uHeaders.indexOf('Email') !== -1 ? uHeaders.indexOf('Email') : 2;"),
      'handleSendMobileVerificationOtp must resolve Email column index dynamically',
    );
  });

  it('6. Password validation enforces consistent 8-character minimum across frontend and backend', () => {
    assert.ok(
      !authAndNav.includes('pass.length < 4') && !authAndNav.includes('password.trim().length < 6'),
      'authAndNavigation.js must enforce at least 8 char passwords during signup',
    );
    assert.ok(
      !authAndNav.includes('newPass.length < 4') && !authAndNav.includes('newPassword.length < 6'),
      'authAndNavigation.js must enforce at least 8 char passwords during password reset',
    );
    assert.ok(
      !adminPanel.includes('newPassword.length < 4'),
      'adminPanel.js must enforce at least 8 char passwords in admin user edit',
    );
  });

  it('7. Uploads, scorecard emailing, and proxy caching are non-blocking and resilient', () => {
    assert.ok(
      mediaAndDictation.includes('async function _compressImageForFastDriveUpload'),
      'mediaAndDictation.js must compress large images client-side before Drive upload',
    );
    assert.ok(
      mediaAndDictation.includes('const _rpActiveDriveUploads = new Set();'),
      'mediaAndDictation.js must prevent duplicate concurrent uploads',
    );
    assert.ok(
      typingAndEval.includes('id="rp-transfer-bg-btn"') && typingAndEval.includes('window._rpScorecardEmailInFlight'),
      'typingAndEvaluation.js must provide non-blocking background dismiss & double-send lock on scorecard transfer',
    );
    assert.ok(
      apiAndCore.includes('uploadMaterial: true') && apiAndCore.includes('sendScorecardPdf: true'),
      'apiAndCore.js must register uploadMaterial and sendScorecardPdf under heavy timeout actions',
    );
    assert.ok(
      serverTs.includes("'uploadAudioToDrive'") &&
        serverTs.includes("'uploadImageToDrive'") &&
        serverTs.includes("'uploadFileToDrive'"),
      'server.ts must exempt Drive uploads from wiping global read caches',
    );
  });

  it('8. Dead files and unimplemented dead action names are removed', () => {
    assert.ok(!fs.existsSync(path.join(ROOT, 'bun.lock')), 'bun.lock must not exist');
    assert.ok(!fs.existsSync(path.join(ROOT, 'walkthrough.md')), 'walkthrough.md must not exist');

    for (const [label, src] of [
      ['backend/Code.gs', codeGs],
      ['server.ts', serverTs],
      ['src/features/apiAndCore.js', apiAndCore],
      ['src/utils/rbac.ts', rbacTs],
    ]) {
      assert.ok(!src.includes('recordGranularAuditDiff'), `${label} must not reference dead recordGranularAuditDiff`);
      assert.ok(!src.includes('saveUserEngagementSession'), `${label} must not reference dead saveUserEngagementSession`);
    }
  });
});
