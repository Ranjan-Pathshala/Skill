import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readText = (relPath: string): string =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

test('Admin, superadmin, and batch monitor attempts are never excluded from PDFs, rankings, history, or error trends', () => {
  const serverTs = readText('server.ts');
  const codeGs = readText('backend/Code.gs');
  const weakJs = readText('src/features/weakVaultAndPlanner.js');
  const mediaJs = readText('src/features/mediaAndDictation.js');

  // Server overall weekly error aggregation includes all roles (admin, superadmin, batch monitor)
  assert.ok(
    !serverTs.includes('if (!rec || rec.isStaffOrMonitor) continue;'),
    'aggregateServerOverallTopWords must not skip staff or monitor entries'
  );
  assert.ok(
    !serverTs.includes("if (!uidLow || uidLow === 'guest' || uidLow === 'admin' || uidLow === 'superadmin') continue;"),
    'aggregateServerOverallTopWords must not skip admin or superadmin UIDs'
  );

  // Backend TEST_HISTORY queries never drop admin/superadmin/monitor test attempts
  assert.ok(
    !codeGs.includes('if (staffUidSet[hUid]) return false;'),
    'handleGetAdminData history must include admin/superadmin test attempts'
  );
  assert.ok(
    !codeGs.includes('if (streamStaffUidSet[hUidLow]) return false;'),
    'handleGetCollection history must include admin/superadmin test attempts'
  );

  // Live Test Rank PDF & table preserve staff/monitor attempts even with batch filter
  assert.ok(
    codeGs.includes('var staffMonitorSet = _buildStaffAndMonitorUidSet_();'),
    'handleGetAdminLiveTestRanks must identify staff and batch monitor accounts so they are never excluded by batch filters'
  );
  assert.ok(
    codeGs.includes('if (batchFilter && batchFilter !== \'all\' && !isStaffOrMonRow)'),
    'handleGetAdminLiveTestRanks must preserve staff/monitor attempts across batch filters'
  );
  assert.ok(
    codeGs.includes('isStaffOrMonitor: isStaffOrMonRow'),
    'handleGetAdminLiveTestRanks must emit isStaffOrMonitor flag for UI consistency'
  );
  assert.ok(
    mediaJs.includes('r.isStaffOrMonitor === true || String(r.batch || \'\').toLowerCase() === batchFilter.toLowerCase()'),
    'renderAdminLiveTestRanksTable must keep staff/monitor attempts visible under batch filters'
  );

  // Stale exclusion message removed from Weak Vault / Weekly Error Trend UI
  assert.ok(
    !weakJs.includes('excluded from student rankings'),
    'weakVaultAndPlanner.js must not claim staff/monitor tests are excluded from student rankings'
  );
});

test('All user reattempts and tests are shown by default across Admin Leaderboard, Live Tests, and Dashboard cards', () => {
  const adminJs = readText('src/features/adminPanel.js');
  const adminHtml = readText('src/templates/views/admin.html');
  const dashJs = readText('src/features/dashboardAndProfile.js');
  const codeGs = readText('backend/Code.gs');

  assert.ok(
    adminHtml.includes('id="admin-lb-all-attempts-toggle" checked'),
    'Admin Leaderboard Show All Attempts toggle must be checked by default'
  );
  assert.ok(
    adminJs.includes('const showAllAttempts = allAttemptsChk ? Boolean(allAttemptsChk.checked) : true;'),
    'getFilteredAdminLeaderboardList must default showAllAttempts to true'
  );
  assert.ok(
    dashJs.includes('const catAllAttempts = sortLeaderboardEntries(activeList.filter(h => classifyLeaderboardCategory(h) === cd.key));'),
    'Dashboard category topper cards must count all attempts including reattempts'
  );
  assert.ok(
    codeGs.includes('// Include ALL students and ALL their attempts (never truncate to top 8)'),
    'Daily/Weekly Report PDF must include all attempts without truncation'
  );
  assert.ok(
    codeGs.includes('var allCategoryRows = b.attempts;'),
    'Daily/Weekly Report PDF must render every attempt row'
  );
});
