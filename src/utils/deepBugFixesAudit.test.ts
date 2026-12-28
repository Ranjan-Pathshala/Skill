import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const readText = (relPath: string) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');

test('backend image offload and payment proof resolver reject unsafe SVG MIME types', () => {
  const codeGs = readText('backend/Code.gs');
  const offloadMatch = codeGs.match(/function offloadBase64ImageToDrive_[\s\S]*?\n\}/);
  assert.ok(offloadMatch, 'offloadBase64ImageToDrive_ must exist');
  assert.match(
    offloadMatch[0],
    /image\\\/\(\?:jpeg\|jpg\|png\|webp\|gif\)/,
    'offloadBase64ImageToDrive_ must allowlist raster image MIME types only',
  );
  assert.doesNotMatch(
    offloadMatch[0],
    /image\\\/\[a-zA-Z0-9\.\+-\]\+/,
    'offloadBase64ImageToDrive_ must not use an unrestricted image/* MIME regex',
  );

  const proofMatch = codeGs.match(/function resolveStoredPaymentProofUrl_[\s\S]*?\n\}/);
  assert.ok(proofMatch, 'resolveStoredPaymentProofUrl_ must exist');
  assert.match(
    proofMatch[0],
    /image\\\/\(\?:jpeg\|jpg\|png\|webp\)/,
    'resolveStoredPaymentProofUrl_ must allowlist JPG/PNG/WEBP data URLs only',
  );
});

test('backend staff shift handlers never release an outer global write lock early', () => {
  const codeGs = readText('backend/Code.gs');
  const checkInMatch = codeGs.match(/function handleStaffCheckInOut[\s\S]*?\nfunction getStaffAttendanceColMap_/);
  assert.ok(checkInMatch, 'handleStaffCheckInOut must exist');
  assert.match(
    checkInMatch[0],
    /DbConnectionManager\.isWriteLocked/,
    'handleStaffCheckInOut must detect when an outer write lock is already held',
  );
  assert.match(
    checkInMatch[0],
    /if\s*\(!hasOuterWriteLock\s*&&\s*gotLock\s*&&\s*scriptLock\)\s*scriptLock\.releaseLock\(\)/,
    'handleStaffCheckInOut must only release its own lock when no outer write lock is held',
  );

  const autoCloseMatch = codeGs.match(/function autoCloseStaleStaffShifts_[\s\S]*?\nfunction computeShiftAutoOutputCounts_/);
  assert.ok(autoCloseMatch, 'autoCloseStaleStaffShifts_ must exist');
  assert.match(
    autoCloseMatch[0],
    /DbConnectionManager\.isWriteLocked/,
    'autoCloseStaleStaffShifts_ must detect when an outer write lock is already held',
  );
  assert.match(
    autoCloseMatch[0],
    /if\s*\(!hasOuterWriteLock\s*&&\s*gotLock\s*&&\s*scriptLock\)\s*scriptLock\.releaseLock\(\)/,
    'autoCloseStaleStaffShifts_ must only release its own lock when no outer write lock is held',
  );
});

test('restricted Admins are batch-scoped when replying to batch message threads', () => {
  const codeGs = readText('backend/Code.gs');
  const replyMatch = codeGs.match(/function handleReplyBatchGroupMessage[\s\S]*?\nfunction handleDeleteBatchGroupMessage/);
  assert.ok(replyMatch, 'handleReplyBatchGroupMessage must exist');
  assert.match(
    replyMatch[0],
    /resolveCallerAdminScopeFromPayload_\(payload\)/,
    'handleReplyBatchGroupMessage must resolve restricted Admin scope',
  );
  assert.match(
    replyMatch[0],
    /isBatchAllowedForRestrictedAdminServer_\(replyAdminScope,\s*msgBatchName\)/,
    'handleReplyBatchGroupMessage must verify the thread batch belongs to the restricted Admin scope',
  );
});

test('dropped payment proof attachments are surfaced across backend and frontend checkout flows', () => {
  const codeGs = readText('backend/Code.gs');
  assert.match(codeGs, /paymentProofDropped:\s*feeProofDropped/, 'fee checkout must report paymentProofDropped');
  assert.match(codeGs, /paymentProofDropped:\s*bookProofDropped/, 'book checkout must report paymentProofDropped');

  const feesJs = readText('src/features/feesAndBilling.js');
  assert.match(feesJs, /if\s*\(res\.paymentProofDropped\)/, 'feesAndBilling.js must warn on dropped proof');

  const bookJs = readText('src/features/bookStore.js');
  assert.match(bookJs, /res\.paymentProofDropped\s*\?\s*'warning'\s*:\s*'success'/, 'bookStore.js must warn on dropped proof');
});

test('free sample typing test guards paste input events and scrolls result into view', () => {
  const sampleTs = readText('src/features/freeSampleAndPlans.ts');
  assert.match(sampleTs, /insertFromPaste/, 'free sample modal must block insertFromPaste beforeinput events');
  assert.match(sampleTs, /scrollIntoView/, 'free sample modal must scroll the result card into view');
  assert.doesNotMatch(
    sampleTs,
    /FREE_SAMPLE_DURATION_SECONDS - remainingSeconds \|\|/,
    'free sample elapsed calculation must rely directly on startedAtMs clock delta',
  );
});
