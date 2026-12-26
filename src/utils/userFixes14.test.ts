import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { computeDualTimeSpeedSummary, formatCleanDurationLabel } from './portalStats.ts';
import { extractPureDurationLabel } from './enterpriseHelpers.ts';

const ROOT = path.resolve(import.meta.dirname, '..', '..');

test('UserFix14 Item 9: formatCleanDurationLabel & computeDualTimeSpeedSummary normalize Auto user-time labels consistently', () => {
  assert.equal(formatCleanDurationLabel('Auto (8 Mins User Time)', 10), '8 Mins');
  assert.equal(formatCleanDurationLabel('07m 45s (Submitted at 14 Dec 2026)', 10), '07m 45s');
  assert.equal(formatCleanDurationLabel('auto', 12), '12 Mins');
  assert.equal(formatCleanDurationLabel('NaN Mins', 10), '10 Mins');
  assert.equal(formatCleanDurationLabel('', 0), '-');

  const dual = computeDualTimeSpeedSummary({
    timeDuration: 'Auto (5 Mins User Time)',
    timeTaken: '5 Mins',
    grossSpeed: 80,
    netSpeed: 76,
    totalTypedWords: 400,
    correctWords: 380,
    accuracyPct: 95,
  });
  assert.equal(dual.timeDurationLabel, '5 Mins');
  assert.equal(dual.timeTakenLabel, '5 Mins');
  assert.equal(dual.userGrossWpm, 80);
  assert.equal(dual.userNetWpm, 76);
});

test('UserFix14 Items 1 & 6: backend Code.gs active users summary, tail-only activity log read, and live reading time seconds/skip persistence parse cleanly', () => {
  const gs = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');
  assert.doesNotThrow(() => new vm.Script(gs, { filename: 'Code.gs' }));
  assert.ok(gs.includes('function computePortalActiveAndTotalUsersSummary_('));
  assert.ok(gs.includes("getLastSheetRowsFast_('ACTIVITY_LOGS', 120)"));
  assert.ok(gs.includes('readingTimeSeconds'));
  assert.ok(gs.includes('allowSkipReadingTime'));
});

test('UserFix14 Items 2, 3, 4, 5, 6, 7: Stealth video player, mobile audio/PDF toolbars, full leaderboard modal, live countdowns, and 1-sec + skip reading timer', () => {
  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  const coreModals = fs.readFileSync(path.join(ROOT, 'src/templates/modals/core-modals.html'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  const polishCss = fs.readFileSync(path.join(ROOT, 'src/styles/theme-polish.css'), 'utf8');

  // Item 2: Stealth YouTube player
  assert.ok(mediaJs.includes('https://www.youtube-nocookie.com/embed/'));
  assert.ok(mediaJs.includes('rp-stealth-video-wrap') && mediaJs.includes('rp-stealth-pause-curtain'));
  assert.ok(!mediaJs.includes("evt.origin.includes('youtube.com')"));
  assert.ok(!mediaJs.includes('YouTube Audio restarted.'));
  assert.ok(!mediaJs.includes('fa-brands fa-youtube'));

  // Item 3 & 4 & 7: Mobile audio-only mode, full topper leaderboard, PDF toolbar
  assert.ok(coreModals.includes('rp-full-lb-modal') && coreModals.includes('rp-pdf-reader-topbar'));
  assert.ok(mediaJs.includes('rp-pdf-toolbar-cluster') && mediaJs.includes('rp-audio-scrubber-box'));
  assert.ok(polishCss.includes('#today-full-leaderboard-modal > .rp-full-lb-modal'));
  assert.ok(polishCss.includes('justify-content: flex-start !important;'));

  // Item 5: Live countdown restored on cards, reminder cards, and dictation room
  assert.ok(mediaJs.includes('data-lt-mode="live"'));
  assert.ok(mediaJs.includes('window.__rpDictationLiveTimerInterval'));

  // Item 6: 1-sec reading timer + skippable toggle
  assert.ok(adminHtml.includes('id="eval-reading-time-secs"'));
  assert.ok(adminHtml.includes('id="live-test-custom-reading-secs"'));
  assert.ok(adminHtml.includes('id="live-test-allow-skip-reading"'));
  assert.ok(mediaJs.includes('allowSkipReadingTime'));
});

test('UserFix14 Items 8, 10, 11: Scorecard deduplication, CBT mobile zero-duplicate controls, and Skill Typing / Learning mobile safe-area layout', () => {
  const typingJs = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  const examsCss = fs.readFileSync(path.join(ROOT, 'src/styles/exams.css'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(ROOT, 'src/styles/layout.css'), 'utf8');
  const learningHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/learningtyping.html'), 'utf8');

  // Item 8: Deduplicated scorecard pills while preserving required highest-mistake section
  assert.ok(typingJs.includes('id="highest-mistake-words-section-card"'));
  assert.ok(!typingJs.includes('Total Section Mistakes:'));
  assert.ok(!typingJs.includes('Total Exact Correct Words:'));

  // Item 10: Mobile CBT zero-duplicate controls
  assert.ok(examsCss.includes('#cbt-active-interface .rp-cbt-ssc-left-brand'));
  assert.ok(examsCss.includes('#cbt-active-interface .rp-cbt-mobile-sec-submit-btn'));

  // Item 11: Skill Typing & Learning Typing mobile upper bar & bottom safe-area clearance
  assert.ok(examsCss.includes('var(--rp-vvh, 100dvh) !important'));
  assert.ok(layoutCss.includes('#learning-section-passages-card'));
  assert.ok(learningHtml.includes('rp-learning-practice-head-left'));
  assert.ok(learningHtml.includes('rp-learning-passages-toolbar'));
});

test('UserFix14 Regression Guard: stealth curtain CSS, duration extraction, live countdown chips, skip precedence, CBT sync, KPI deck, and learning search selector', () => {
  const polishCss = fs.readFileSync(path.join(ROOT, 'src/styles/theme-polish.css'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(ROOT, 'src/styles/layout.css'), 'utf8');
  const mediaJs = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  const cbtJs = fs.readFileSync(path.join(ROOT, 'src/features/cbtArena.js'), 'utf8');
  const typingJs = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  const adminHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/admin.html'), 'utf8');
  const serverTs = fs.readFileSync(path.join(ROOT, 'server.ts'), 'utf8');

  // Item 1: Tightened public stats cache & invalidation on auth/user mutations
  assert.ok(serverTs.includes("getPublicStats: { ttlMs: 30000, swrMs: 600000 }"));
  assert.ok(serverTs.includes('::pub::getPublicStats::'));

  // Item 2: Stealth pause curtain hides when playing & edge masks + control row present
  assert.ok(polishCss.includes('.rp-stealth-pause-curtain.is-playing'));
  assert.ok(polishCss.includes('.rp-stealth-edge-mask-top'));
  assert.ok(polishCss.includes('.rp-stealth-edge-mask-bottom'));
  assert.ok(mediaJs.includes('rp-stealth-ctrl-row'));
  assert.ok(!mediaJs.includes('YouTube supports up to 2.0x'));

  // Item 3: Audio-only lecture overview styled cleanly for mobile
  assert.ok(mediaJs.includes('rp-audio-notes-head'));
  assert.ok(polishCss.includes('.rp-reader-audio-dark-mode #reader-modal-top-bar'));

  // Item 4: Full leaderboard excluded from mobile modal clamps
  assert.ok(polishCss.includes('.rp-full-lb-table-wrap'));

  // Item 5: Duplicate dashboard live-test strip completely deleted from DOM & JS (Section 02 Overview & Live Tests tab show live tests once)
  const dashHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/dashboard.html'), 'utf8');
  assert.ok(!dashHtml.includes('id="dashboard-live-tests-strip"'));
  assert.ok(!mediaJs.includes('dashboard-live-tests-strip'));

  // Item 6: Evaluation rules skip reading time checkbox & Pitman bypass fix
  assert.ok(adminHtml.includes('id="eval-allow-skip-reading"'));
  assert.ok(mediaJs.includes('allowSkipReadingTime'));

  // Item 8: Balanced 6-tile primary KPI deck without duplicated mistake words tile
  assert.ok(typingJs.includes('rp-sc-kpi-deck-6'));
  assert.ok(polishCss.includes('.rp-sc-kpi-row.rp-sc-kpi-deck-6'));

  // Item 9: extractPureDurationLabel strips Auto (...) wrapper and normalizes mins
  assert.equal(extractPureDurationLabel('Auto (8 mins User Time)'), '8 Mins');
  assert.equal(extractPureDurationLabel('Auto (12 Mins User Time) (Submitted at 14 Dec 2026)'), '12 Mins');
  assert.equal(extractPureDurationLabel('auto'), '-');
  assert.equal(extractPureDurationLabel('NaN Mins'), '-');

  // Item 10: Mobile CBT syncs rp-cbt-palette-hidden class with palette state
  assert.ok(cbtJs.includes("classList.toggle('rp-cbt-palette-hidden'"));

  // Item 11: Learning passages search input selector matches actual DOM ID
  assert.ok(layoutCss.includes('#learning-passages-search-input'));
  assert.ok(!layoutCss.includes('#learning-uploaded-search-input'));
});

test('Public Landing, Alert Drawer, Auth Card, Tracks Carousel & RP-Trial spelling refactor', () => {
  const shellHtml = fs.readFileSync(path.join(ROOT, 'src/templates/shell.html'), 'utf8');
  const authHtml = fs.readFileSync(path.join(ROOT, 'src/templates/views/auth.html'), 'utf8');
  const authJs = fs.readFileSync(path.join(ROOT, 'src/features/authAndNavigation.js'), 'utf8');
  const apiJs = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  const adminJs = fs.readFileSync(path.join(ROOT, 'src/features/adminPanel.js'), 'utf8');
  const polishCss = fs.readFileSync(path.join(ROOT, 'src/styles/theme-polish.css'), 'utf8');
  const feesJs = fs.readFileSync(path.join(ROOT, 'src/features/feesAndBilling.js'), 'utf8');

  // 1. Alert drawer: clean header/footer, single 7-day note, no TTL/Subtab jargon, deduped upload template
  assert.ok(shellHtml.includes('id="notification-center-footer"'));
  assert.ok(shellHtml.includes('Auto-cleared after 7 days'));
  assert.ok(!authJs.includes('7-Day TTL'));
  assert.ok(!authJs.includes('Auto-removes in ${remLabel}'));
  assert.ok(authJs.includes('function _dedupeNotificationsList('));
  assert.ok(authJs.includes('function formatCleanAlertTimestamp('));
  assert.ok(!apiJs.includes('Auto-removes after 7 days'));
  assert.ok(!adminJs.includes('New Upload (${type.toUpperCase()})'));
  assert.ok(adminJs.includes('id: editIdSnapshot ? `UP-EDIT-${matIdStr}-${nowMs}` : `UP-${matIdStr}`'));

  // 2. Log In / Sign Up card: Dark toggle moved to public top navbar, single-line tabs, borderless heading
  assert.ok(shellHtml.includes('id="nav-public-theme-toggle-btn"'));
  assert.ok(!authHtml.includes('id="auth-theme-toggle-btn"'));
  assert.ok(!authHtml.includes('rp-auth-intro-ico'));
  assert.ok(polishCss.includes('.rp-vibrant-auth-tabs .auth-tab-btn'));

  // 3. Training Tracks mobile snap-to-card slider & horizontal pill strip
  assert.ok(authHtml.includes('rp-showcase-filter-pills'));
  assert.ok(authJs.includes('function _isShowcaseMobileSnapMode()'));
  assert.ok(polishCss.includes('scroll-snap-type: x mandatory;'));
  assert.ok(polishCss.includes('.rp-showcase-marquee-group[aria-hidden="true"]'));

  // 4. RP-Trial spelling & clean bottom CTA button (no upward arrow)
  assert.ok(authHtml.includes('<strong>RP-Trial</strong>'));
  assert.ok(!authHtml.includes('RP-Trail'));
  assert.ok(!authHtml.includes('fa-arrow-up"></i> Sign In / Create Free Account'));
  assert.ok(feesJs.includes('RP-Trial (Free Forever)'));
  assert.ok(!feesJs.includes('RP-Trail (Free Forever)'));
});


