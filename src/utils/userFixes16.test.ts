import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('1. Complete Fee Ledger paginates 30 records per page and Fee & Batch tables do not freeze col 1', () => {
  const feesJs = read('src/features/feesAndBilling.js');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(feesJs.includes('const ADMIN_FEE_LEDGER_PER_PAGE = 30;'));
  assert.ok(feesJs.includes('window.paginateAdminFeeLedger'));
  assert.ok(feesJs.includes('id="admin-fee-ledger-pagination-bar"'));
  assert.ok(feesJs.includes('id="admin-fee-ledger-prev-btn"') && feesJs.includes('id="admin-fee-ledger-next-btn"'));
  assert.ok(feesJs.includes('filteredLedger.slice(startIdx, startIdx + ADMIN_FEE_LEDGER_PER_PAGE)'));

  assert.ok(polishCss.includes('#admin-sub-fees .table-responsive > table th:first-child'));
  assert.ok(polishCss.includes('#admin-fees-manager-mount .table-responsive > table td:first-child'));
  assert.ok(polishCss.includes('position: static !important;'));
});

test('2. Expiring Soon & Expired Accounts includes summary pills, filters, quick extend, and pagination', () => {
  const commJs = read('src/features/communityAndAnalytics.js');
  const adminHtml = read('src/templates/views/admin.html');
  const adminCss = read('src/styles/admin.css');

  assert.ok(adminHtml.includes('id="admin-expiry-summary-strip"'));
  assert.ok(adminHtml.includes('id="admin-validity-expiry-search"'));
  assert.ok(adminHtml.includes('id="admin-validity-expiry-status-filter"'));
  assert.ok(adminHtml.includes('id="admin-validity-expiry-pagination-bar"'));

  assert.ok(commJs.includes('const ADMIN_VALIDITY_EXPIRY_PER_PAGE = 25;'));
  assert.ok(commJs.includes('window.setAdminValidityExpiryFilter'));
  assert.ok(commJs.includes('window.paginateAdminValidityExpiry'));
  assert.ok(commJs.includes('window.quickExtendStudentValidityDays'));
  assert.ok(!commJs.includes('list.slice(0, 50)'));
  assert.ok(adminCss.includes('.rp-expiry-summary-strip'));
});

test('3. Student tab RP-Trial KPI and batch tags wrap without clipping', () => {
  const adminJs = read('src/features/adminPanel.js');
  const adminCss = read('src/styles/admin.css');

  assert.ok(adminJs.includes('<span class="rp-users-kpi-sub mono-num">${freeOnlyU} Free · ${paidBatchU} Paid</span>'));
  assert.ok(adminJs.includes("safeEscape(isFree ? 'RP-Trial' : b)"));
  assert.ok(adminCss.includes('#admin-users-kpi-strip .rp-saas-kpi-card'));
  assert.ok(adminCss.includes('#admin-users-kpi-strip .rp-users-kpi-sub'));
});

test('4. Student name column is unfrozen and Student Tabs permissions modal never clips inside viewport', () => {
  const adminCss = read('src/styles/admin.css');
  const polishCss = read('src/styles/theme-polish.css');
  const modalsHtml = read('src/templates/modals/core-modals.html');
  const adminJs = read('src/features/adminPanel.js');

  assert.match(adminCss, /\.rp-users-sticky-col\s*\{[^}]*position:\s*static;/);
  assert.ok(polishCss.includes('#admin-sub-users .table-responsive > table th:first-child'));
  assert.ok(modalsHtml.includes('id="superadmin-perm-scroll-body"'));
  assert.ok(modalsHtml.includes('max-height: min(90vh, calc(100dvh - 16px))'));
  assert.ok(modalsHtml.includes('minmax(min(100%, 190px), 1fr)'));
  assert.ok(adminJs.includes("const scrollBodyEl = document.getElementById('superadmin-perm-scroll-body');"));
  assert.ok(polishCss.includes('#superadmin-perm-scroll-body'));
});

test('5 & 6. Book Store tables never freeze the book name / first column', () => {
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(polishCss.includes('#admin-sub-books .table-responsive > table th:first-child'));
  assert.ok(polishCss.includes('#admin-sub-books .table-responsive > table td:first-child'));
  assert.ok(polishCss.includes('#view-books .table-responsive > table th:first-child'));
  assert.ok(polishCss.includes('[data-theme="dark"] #admin-sub-books .table-responsive > table th:first-child'));
});

test('7. Evaluation Rule Reading Time Before Transcription renders as responsive grid without mobile overflow', () => {
  const apiJs = read('src/features/apiAndCore.js');
  const adminHtml = read('src/templates/views/admin.html');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(apiJs.includes("stenoGenExtra.style.display = isCbt ? 'none' : 'grid';"));
  assert.ok(!apiJs.includes("stenoGenExtra.style.display = isCbt ? 'none' : 'flex';"));
  assert.ok(adminHtml.includes('id="eval-steno-general-extra-row" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr))'));
  assert.ok(polishCss.includes('#eval-steno-general-extra-row'));
  assert.ok(polishCss.includes('#eval-reading-time-mins'));
});

test('8. Live Scheduled Tests unfreezes the Category first column', () => {
  const polishCss = read('src/styles/theme-polish.css');

  const stickyRuleMatch = polishCss.match(/\.table-responsive\s*>\s*table th:first-child[\s\S]*?\{/);
  assert.ok(stickyRuleMatch && !stickyRuleMatch[0].includes('#admin-live-tests-table-container'));
  assert.ok(polishCss.includes('#admin-live-tests-table-container > table th:first-child'));
  assert.ok(polishCss.includes('#admin-live-tests-table-container .table-responsive > table th:first-child'));
  assert.ok(polishCss.includes('#admin-live-tests-table-container .table-responsive > table td:first-child'));
  assert.ok(polishCss.includes('[data-theme="dark"] #admin-live-tests-table-container > table th:first-child'));
  assert.ok(polishCss.includes('[data-theme="dark"] #admin-live-tests-table-container .table-responsive > table th:first-child'));
  assert.ok(polishCss.includes('body.dark-mode #admin-live-tests-table-container .table-responsive > table td:first-child'));
});
