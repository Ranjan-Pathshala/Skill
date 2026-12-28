import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { resolveMutationOutcome, watchCloudSyncPromise } from './cloudSyncHelpers.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('resolveMutationOutcome safely handles null, undefined, non-object, failure, and success responses', () => {
  assert.deepEqual(resolveMutationOutcome(null, 'OK', 'Failed cleanly'), {
    ok: false,
    message: 'Failed cleanly',
  });
  assert.deepEqual(resolveMutationOutcome(undefined, 'OK', 'Failed cleanly'), {
    ok: false,
    message: 'Failed cleanly',
  });
  assert.deepEqual(resolveMutationOutcome('bad', 'OK', 'Failed cleanly'), {
    ok: false,
    message: 'Failed cleanly',
  });
  assert.deepEqual(
    resolveMutationOutcome({ success: false, message: 'Server rejected' }, 'OK', 'Fallback fail'),
    { ok: false, message: 'Server rejected' }
  );
  assert.deepEqual(
    resolveMutationOutcome({ success: false, error: 'Database busy' }, 'OK', 'Fallback fail'),
    { ok: false, message: 'Database busy' }
  );
  assert.deepEqual(resolveMutationOutcome({ success: false }, 'OK', 'Fallback fail'), {
    ok: false,
    message: 'Fallback fail',
  });
  assert.deepEqual(resolveMutationOutcome({ success: true }, 'Deleted!', 'Fail'), {
    ok: true,
    message: 'Deleted!',
  });
  assert.deepEqual(resolveMutationOutcome({ success: true, message: 'All good' }, 'Deleted!', 'Fail'), {
    ok: true,
    message: 'All good',
  });
});

test('watchCloudSyncPromise surfaces server rejection and network failures via notify callback', async () => {
  const notices: Array<{ msg: string; variant?: string }> = [];
  const notify = (msg: string, variant?: string) => {
    notices.push({ msg, variant });
  };

  // Success does not warn
  watchCloudSyncPromise(Promise.resolve({ success: true }), 'Saved locally', notify);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(notices.length, 0);

  // Explicit { success: false } warns with message
  watchCloudSyncPromise(Promise.resolve({ success: false, message: 'Permission denied' }), 'Batch updated locally', notify);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].variant, 'warning');
  assert.match(notices[0].msg, /Batch updated locally: Permission denied/);

  // Promise rejection warns generically without stack disclosure
  watchCloudSyncPromise(Promise.reject(new Error('ETIMEDOUT')), 'Planner saved locally', notify);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(notices.length, 2);
  assert.equal(notices[1].variant, 'warning');
  assert.match(notices[1].msg, /Planner saved locally\. Please check your connection\./);

  // Non-thenable input is safely ignored
  assert.doesNotThrow(() => watchCloudSyncPromise(undefined, 'Ignored', notify));
});

test('Admin mutations guard null responses before showing toasts or wiping local banner/subtab/material state', () => {
  const admin = read('src/features/adminPanel.js');

  // Regression: no unguarded res.message calls before checking success
  assert.doesNotMatch(admin, /const res = await apiCall\('deleteMaterial'[\s\S]{0,80}showToast\(res\.message/);
  assert.doesNotMatch(admin, /newSubtabName: newName[\s\S]{0,60}showToast\(res\.message\)/);
  assert.doesNotMatch(admin, /apiCall\('manageSubtab', \{ subAction: 'delete'[\s\S]{0,60}showToast\(res\.message/);
  assert.doesNotMatch(admin, /apiCall\('updateBannerSettings', emptyBanner\);[\s\S]{0,220}showToast\(res\.message/);

  // Member access modal must escape option attributes, label text, and batch checkbox labels with escapeHtml
  assert.match(admin, /data-name="\$\{escapeHtml\(String\(p\.name \|\| ''\)\)\}"[\s\S]{0,320}>\$\{escapeHtml\(label\)\}<\/option>/);
  assert.match(admin, /const safeB = escapeHtml\(b\);[\s\S]{0,400}value="\$\{safeB\}" \$\{checked\}> \$\{safeB\}/);

  // Key background mutations use watchCloudSyncPromise
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('saveInstituteBatches'/);
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('appointBatchMonitor'/);
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('deleteBatchGroupMessage'/);
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('updateUserBatch'/);
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('updateDashboardCustomBanner'/);
  assert.match(admin, /watchCloudSyncPromise\(\s*apiCall\('saveBatchValidityMap'/);
});

test('Media, Dashboard, Planner, and Community cloud sync mutations surface errors cleanly', () => {
  const media = read('src/features/mediaAndDictation.js');
  assert.doesNotMatch(media, /showToast\(res\.success \?/);
  assert.match(media, /resolveMutationOutcome\(/);

  const dash = read('src/features/dashboardAndProfile.js');
  assert.match(dash, /watchCloudSyncPromise\(\s*apiCall\('saveDailyGoalProgress'/);
  assert.match(dash, /watchCloudSyncPromise\(\s*apiCall\('updateDateSpecificBanners'/);

  const weak = read('src/features/weakVaultAndPlanner.js');
  assert.match(weak, /watchCloudSyncPromise\(\s*apiCall\('saveWeeklyStudyPlanner'/);

  const comm = read('src/features/communityAndAnalytics.js');
  assert.match(comm, /apiCall\('saveTelegramWebhookConfig'[\s\S]{0,350}if \(res && res\.success === false\)/);
});
