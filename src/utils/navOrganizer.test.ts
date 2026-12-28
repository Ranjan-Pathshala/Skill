import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_MODULE_GROUP_MAP,
  computeAdminGroupCounts,
  getAdminModuleGroup,
  matchesAdminModuleFilter,
  matchesNavigationQuery,
} from './navOrganizer.ts';

const ROOT = process.cwd();

describe('navOrganizer helper', () => {
  it('maps all known admin subtabs into valid workflow groups', () => {
    const keys = Object.keys(ADMIN_MODULE_GROUP_MAP);
    assert.equal(keys.length, 17);
    assert.equal(getAdminModuleGroup('content'), 'content');
    assert.equal(getAdminModuleGroup('evaluation'), 'content');
    assert.equal(getAdminModuleGroup('users'), 'students');
    assert.equal(getAdminModuleGroup('fees'), 'students');
    assert.equal(getAdminModuleGroup('scheduled-alerts'), 'comms');
    assert.equal(getAdminModuleGroup('feedback-admin'), 'comms');
    assert.equal(getAdminModuleGroup('logs'), 'system');
    assert.equal(getAdminModuleGroup('enterprise-ops'), 'system');
    assert.equal(getAdminModuleGroup('unknown-custom'), 'system');
  });

  it('matches navigation queries across multi-token labels and route keys', () => {
    assert.equal(matchesNavigationQuery('Dashboard', 'dashboard', ''), true);
    assert.equal(matchesNavigationQuery('Mock Exams (CBT)', 'cbttest', 'cbt mock'), true);
    assert.equal(matchesNavigationQuery('Batch Monitor & Communication', 'batchhub', 'monitor'), true);
    assert.equal(matchesNavigationQuery('Typing for Beginners', 'learningtyping', 'pitman'), false);
  });

  it('filters admin modules by both workflow group and search query', () => {
    assert.equal(
      matchesAdminModuleFilter({ subtabKey: 'fees', label: 'Fees & Batches', activeGroup: 'students', query: 'fee' }),
      true
    );
    assert.equal(
      matchesAdminModuleFilter({ subtabKey: 'fees', label: 'Fees & Batches', activeGroup: 'comms', query: '' }),
      false
    );
    assert.equal(
      matchesAdminModuleFilter({ subtabKey: 'logs', label: 'Security & Logs', activeGroup: 'all', query: 'security' }),
      true
    );
  });

  it('computes accurate counts per admin group', () => {
    const counts = computeAdminGroupCounts(Object.keys(ADMIN_MODULE_GROUP_MAP));
    assert.deepEqual(counts, {
      all: 17,
      content: 5,
      students: 4,
      comms: 5,
      system: 3,
    });
  });
});

describe('reorganized shell.html and admin.html structure', () => {
  it('reorganizes shell.html into 6 unnumbered semantic groups with CSP-safe search', () => {
    const shellHtml = fs.readFileSync(path.join(ROOT, 'src/templates/shell.html'), 'utf8');
    assert.ok(shellHtml.includes('id="nav-menu-search-input"'));
    assert.ok(shellHtml.includes('name="rp_q_nav_menu_search"'));
    assert.ok(shellHtml.includes('autocomplete="off"'));
    assert.ok(!/\bon[a-z]+\s*=/i.test(shellHtml), 'shell.html must remain free of inline event handlers');
    assert.ok(shellHtml.includes('<span>Batch Monitor &amp; Communication</span>'));
    assert.ok(shellHtml.includes('id="admin-nav-category-divider"'));
    assert.ok(shellHtml.includes('id="menu-theme-toggle-btn"'));

    const expectedGroups = [
      'Overview',
      'Practice &amp; Exams',
      'Progress &amp; Batch',
      'Library &amp; Support',
      'Administration',
    ];
    for (const grp of expectedGroups) {
      assert.ok(shellHtml.includes(`> ${grp}</li>`), `missing semantic nav group: ${grp}`);
    }
    assert.ok(shellHtml.includes('<span>Revision &amp; Planner</span>'));
    assert.ok(!/class="nav-category-divider"[^>]*>.*\b[1-7]\.\s/.test(shellHtml), 'numbered prefixes should be removed from sidebar dividers');
  });

  it('consolidates 17 admin permissions into 14 focused module buttons with data-admin-group and hub coverage', () => {
    const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
    assert.ok(adminHtml.includes('id="admin-module-search-input"'));
    assert.ok(adminHtml.includes('name="rp_q_admin_module_search"'));
    assert.ok(adminHtml.includes('id="admin-module-group-tabs"'));
    assert.ok(adminHtml.includes('id="admin-main-subtab-bar"'));

    const btnMatches = [...adminHtml.matchAll(/<button[^>]*data-admin-subtab="([^"]+)"[^>]*>/g)];
    const topLevelSeen = new Set<string>();
    const coveredKeys = new Set<string>();
    for (const m of btnMatches) {
      const sub = m[1];
      const tag = m[0];
      topLevelSeen.add(sub);
      coveredKeys.add(sub);
      const grpMatch = tag.match(/data-admin-group="([^"]+)"/);
      assert.ok(grpMatch, `admin subtab "${sub}" missing data-admin-group`);
      assert.equal(grpMatch[1], getAdminModuleGroup(sub), `admin subtab "${sub}" group mismatch`);
      const hubMatch = tag.match(/data-admin-hub-members="([^"]+)"/);
      if (hubMatch) {
        for (const member of hubMatch[1].split(',').map((s) => s.trim()).filter(Boolean)) {
          coveredKeys.add(member);
        }
      }
    }
    assert.equal(topLevelSeen.size, 14, 'top-level admin module bar should show 14 consolidated buttons');
    assert.equal(coveredKeys.size, 17, 'all 17 admin subtab permissions must remain reachable');
  });
});
