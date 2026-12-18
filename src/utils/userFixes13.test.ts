import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatHumanReadableDate } from './formatting.ts';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('Help Desk dropdowns restore helpful emojis across category and priority options', () => {
  const feedbackHtml = read('src/templates/views/feedback.html');
  ['🛠️', '✍️', '💬', '⚖️', '📚', '🟢', '🟡', '🔴'].forEach((emoji) => {
    assert.ok(feedbackHtml.includes(emoji), `feedback.html should include restored option emoji ${emoji}`);
  });
});

test('Sidebar menu refactor: switch theme toggle, Log Out at bottom, neutral collapse button, unified Batch Monitor title', () => {
  const shellHtml = read('src/templates/shell.html');
  const compCss = read('src/styles/components.css');
  const polishCss = read('src/styles/theme-polish.css');

  assert.ok(shellHtml.includes('id="menu-theme-toggle-btn"') && shellHtml.includes('role="switch"'));
  assert.ok(shellHtml.includes('rp-theme-switch-track') && shellHtml.includes('Light Theme'));
  assert.ok(!shellHtml.includes('Dark Mode') || shellHtml.includes('Light Theme'));
  assert.ok(shellHtml.includes('id="menu-bottom-utility-bar"') && shellHtml.includes('<span>Log Out</span>'));
  assert.ok(shellHtml.includes('rp-menu-logout-outline-btn'));
  assert.ok(!shellHtml.includes('<span>Exit</span>'));
  assert.ok(shellHtml.includes('<span>Batch Monitor &amp; Communication</span>'));

  const collapseIdx = compCss.indexOf('.rp-nav-collapse-btn');
  const collapseSnippet = compCss.slice(collapseIdx, collapseIdx + 900);
  assert.ok(!collapseSnippet.includes('#ec4899') && !collapseSnippet.includes('#f43f5e'), 'Collapse button must not use pink/magenta gradient');
  assert.ok(polishCss.includes('.rp-theme-switch-track') && polishCss.includes('.rp-menu-logout-outline-btn'));
});

test('Video Courses: Refresh button, student-friendly tags, adaptive few-items grid, and clean sync completion state', () => {
  const vcHtml = read('src/templates/views/videocourse.html');
  const vcJs = read('src/features/videoAndTutor.js');
  const apiJs = read('src/features/apiAndCore.js');
  const dashJs = read('src/features/dashboardAndProfile.js');

  assert.ok(vcHtml.includes('id="videocourse-refresh-btn"') && vcHtml.includes('Video Courses'));
  assert.ok(vcJs.includes('formatStudentCourseAccessLabel') && vcJs.includes("'Enrolled'") && vcJs.includes("'Free'"));
  assert.ok(vcJs.includes("container.classList.toggle('is-few-items'") && vcJs.includes('rp-vc-coming-soon-card'));
  assert.ok(apiJs.includes('All data loaded'));
  assert.ok(dashJs.includes('All Video Courses Loaded'));
});

test('PDF Library: All PDFs tab label, hidden empty tabs, scroll arrow, corner logo watermark, no View Only, pagination Load More', () => {
  const pdfHtml = read('src/templates/views/pdf.html');
  const dashJs = read('src/features/dashboardAndProfile.js');
  const evalJs = read('src/features/typingAndEvaluation.js');

  assert.ok(pdfHtml.includes('PDF Library'));
  assert.ok(dashJs.includes("const allLabelBase = normType === 'pdf' ? 'All PDFs' : 'All Categories';"));
  assert.ok(dashJs.includes('if (subCount === 0 && !isSel) return;'));
  assert.ok(dashJs.includes('enhanceScrollableSubtabStrip'));
  assert.ok(dashJs.includes('rp-pdf-pagination-footer') && dashJs.includes('${cursor}') && dashJs.includes('${safeItems.length}') && dashJs.includes('Load More'));
  assert.ok(evalJs.includes('rp-thumb-fallback-branded') && evalJs.includes('rp-thumb-watermark-logo'));
  assert.ok(!evalJs.includes('> View Only</span>') && !evalJs.includes('View Only — Download Disabled'));
  assert.ok(evalJs.includes('getStudentMaterialAccessLabel'));
});

test('Book Store: human-readable validity dates, unavailable disabled button styling, real review counts & Code.gs aggregation', () => {
  assert.equal(formatHumanReadableDate('2026-12-31'), '31 Dec 2026');
  assert.equal(formatHumanReadableDate('2026-01-05'), '5 Jan 2026');
  assert.equal(formatHumanReadableDate(''), '');

  const bookJs = read('src/features/bookStore.js');
  const codeGs = read('backend/Code.gs');

  assert.ok(bookJs.includes('formatHumanReadableDate(b.virtualValidityDate)'));
  assert.ok(bookJs.includes('rp-book-unavailable-btn'));
  assert.ok(bookJs.includes('Reviews (${revCount})'));
  assert.ok(codeGs.includes("preloadCachedSheetsBatch_(['BOOKS', 'BOOK_COUPONS', 'BOOK_REVIEWS'])"));
  assert.ok(codeGs.includes('avgRating: revAvg') && codeGs.includes('reviewCount: revCount'));
});

test('Cross-page consistency: sidebar, TAB_DISPLAY_META, permissions, and view titles match cleanly', () => {
  const shellHtml = read('src/templates/shell.html');
  const authJs = read('src/features/authAndNavigation.js');
  const permsTs = read('src/utils/permissions.ts');
  const fbHtml = read('src/templates/views/feedback.html');
  const booksHtml = read('src/templates/views/books.html');

  [
    'Batch Monitor &amp; Communication',
    'Video Courses',
    'PDF Library',
    'RP Book Store',
    'Help Desk &amp; Contacts'
  ].forEach((htmlLabel) => {
    assert.ok(shellHtml.includes(htmlLabel), `Sidebar missing unified label ${htmlLabel}`);
  });

  assert.ok(authJs.includes("label: 'Batch Monitor & Communication'"));
  assert.ok(authJs.includes("label: 'PDF Library'"));
  assert.ok(authJs.includes("label: 'Video Courses'"));
  assert.ok(authJs.includes("label: 'Help Desk & Contacts'"));
  assert.ok(permsTs.includes("label: 'PDF Library'"));
  assert.ok(fbHtml.includes('Help Desk &amp; Contacts'));
  assert.ok(booksHtml.includes('RP Book Store'));
});
