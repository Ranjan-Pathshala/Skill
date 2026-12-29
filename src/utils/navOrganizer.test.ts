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
  shouldDockStudentWorkspaceNav,
} from './navOrganizer.ts';

const ROOT = process.cwd();

describe('navOrganizer helper', () => {
  it('auto-collapses student workspace sidebar inside Admin so two sidebars never stack side-by-side', () => {
    assert.equal(
      shouldDockStudentWorkspaceNav({
        viewportWidth: 1440,
        isLaptopMenuUserHidden: false,
        isImmersiveNavLocked: false,
        activeTab: 'dashboard',
        isAuthenticated: true,
      }),
      true
    );
    assert.equal(
      shouldDockStudentWorkspaceNav({
        viewportWidth: 1440,
        isLaptopMenuUserHidden: false,
        isImmersiveNavLocked: false,
        activeTab: 'admin',
        isAuthenticated: true,
      }),
      false
    );
    assert.equal(
      shouldDockStudentWorkspaceNav({
        viewportWidth: 1440,
        isLaptopMenuUserHidden: false,
        isImmersiveNavLocked: false,
        activeTab: 'analytics',
        isAuthenticated: true,
      }),
      false
    );
    assert.equal(
      shouldDockStudentWorkspaceNav({
        viewportWidth: 390,
        isLaptopMenuUserHidden: false,
        isImmersiveNavLocked: false,
        activeTab: 'dashboard',
        isAuthenticated: true,
      }),
      false
    );
  });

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

  it('exposes all 17 admin permissions directly in a flat single-level sidebar with zero nested hub bars', () => {
    const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
    assert.ok(adminHtml.includes('id="admin-module-search-input"'));
    assert.ok(adminHtml.includes('name="rp_q_admin_module_search"'));
    assert.ok(adminHtml.includes('id="admin-main-subtab-bar"'));
    assert.ok(adminHtml.includes('id="rp-admin-workspace-shell"'));
    assert.ok(!adminHtml.includes('rp-admin-hub-bar'), 'nested .rp-admin-hub-bar strips must be removed');
    assert.ok(!adminHtml.includes('id="admin-module-group-tabs"'), 'redundant top group-filter bar must be removed');

    const btnMatches = [...adminHtml.matchAll(/<button[^>]*data-admin-subtab="([^"]+)"[^>]*>/g)];
    const topLevelSeen = new Set<string>();
    for (const m of btnMatches) {
      const sub = m[1];
      const tag = m[0];
      topLevelSeen.add(sub);
      const grpMatch = tag.match(/data-admin-group="([^"]+)"/);
      assert.ok(grpMatch, `admin subtab "${sub}" missing data-admin-group`);
      assert.equal(grpMatch[1], getAdminModuleGroup(sub), `admin subtab "${sub}" group mismatch`);
      assert.ok(!tag.includes('data-admin-hub-members='), `admin subtab "${sub}" must not nest hidden hub members`);
    }
    assert.equal(topLevelSeen.size, 17, 'flat sidebar must expose all 17 admin tools directly in one click');
  });

  it('flattens student and admin workspaces to single-level tab strips with inline select filters', () => {
    const catalogTabs = ['audio', 'pitman', 'pdf', 'videocourse', 'cbttest', 'words', 'learningtyping'];
    for (const tab of catalogTabs) {
      const html = fs.readFileSync(path.join(ROOT, `src/templates/views/${tab}.html`), 'utf8');
      assert.ok(html.includes(`id="${tab}-enroll-filter-select"`), `${tab}.html missing inline access select`);
      assert.ok(html.includes(`id="${tab}-enroll-filter-bar"`), `${tab}.html must preserve legacy DOM sync hook`);
      assert.ok(
        new RegExp(`id="${tab}-enroll-filter-bar"[^>]*\\bhidden\\b`).test(html),
        `${tab}-enroll-filter-bar must stay visually hidden to avoid stacked pill bars`
      );
    }

    const wordsHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/words.html'), 'utf8');
    assert.ok(wordsHtml.includes('id="words-letter-select"'));
    assert.ok(/id="alphabet-bar"[^>]*\bhidden\b/.test(wordsHtml));

    const learningHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/learningtyping.html'), 'utf8');
    assert.ok(learningHtml.includes('id="learning-passages-category-select"'));
    assert.ok(/id="learning-passages-subtabs"[^>]*\bhidden\b/.test(learningHtml));

    const feedbackHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/feedback.html'), 'utf8');
    assert.ok(feedbackHtml.includes('id="fb-status-filter-select"'));
    assert.ok(feedbackHtml.includes('id="help-contacts-role-select"'));
    assert.ok(!feedbackHtml.includes('id="fb-status-filter-bar"'));
    assert.ok(!feedbackHtml.includes('id="help-contacts-role-filter-bar"'));

    const dashboardHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/dashboard.html'), 'utf8');
    assert.ok(dashboardHtml.includes('id="toppers-timeframe-select"'));
    assert.ok(!dashboardHtml.includes('id="toppers-timeframe-filter-group"'));

    const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
    assert.ok(adminHtml.includes('id="admin-batch-discussion-filter-select"'));
    assert.ok(!adminHtml.includes('id="admin-batch-discussion-filter-bar"'));
    assert.ok(!adminHtml.includes('rp-eval-steps-row'));

    const feesJs = fs.readFileSync(path.join(ROOT, 'src/features/feesAndBilling.js'), 'utf8');
    assert.ok(feesJs.includes('id="rp-buy-plans-type-filter"'));
    assert.ok(!feesJs.includes('rp-merged-plans-filter-bar'));

    const dashJs = fs.readFileSync(path.join(ROOT, 'src/features/dashboardAndProfile.js'), 'utf8');
    assert.ok(dashJs.includes('id="weak-vault-source-select"'));
    assert.ok(dashJs.includes('id="weak-vault-filter-select"'));
    assert.ok(dashJs.includes('id="cbt-rev-mode-select"'));
    assert.ok(!dashJs.includes('id="weak-vault-source-tabs"'));
  });
});

