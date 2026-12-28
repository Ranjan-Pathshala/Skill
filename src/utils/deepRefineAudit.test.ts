import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Boot recovery unregisters stale Service Workers and guards against boot-phase crashes', () => {
  const bootRecovery = read('public/boot-recovery.js');
  assert.doesNotThrow(() => new Function(bootRecovery), 'public/boot-recovery.js must parse cleanly');
  assert.ok(bootRecovery.includes('getRegistrations'), 'boot recovery should unregister stale service workers');
  assert.ok(bootRecovery.includes('unhandledrejection'), 'boot recovery should catch boot-phase promise rejections');
  assert.ok(bootRecovery.includes('isBootSplashActive'), 'boot recovery should detect active splash screen errors');
});

test('Keystroke heatmap and 3-2-1 cue safely render text without HTML injection risks', () => {
  const videoJs = read('src/features/videoAndTutor.js');
  assert.ok(
    videoJs.includes("escapeHtml(String(k).toUpperCase())"),
    'renderKeystrokeRhythmHeatmap must escape key labels before inserting into HTML',
  );

  const enhJs = read('src/utils/studentPortalEnhancements.js');
  assert.ok(
    !enhJs.includes('statusBadge.innerHTML = `<i class="fa-solid fa-bell"></i> Get ready:'),
    '3-2-1 cue badge should use safe DOM text nodes instead of innerHTML',
  );
  assert.ok(enhJs.includes('document.createTextNode(` Get ready: ${st.label}`)'));
});

test('Back-to-Top stays hidden on logged-out auth page and clears footer height', () => {
  const helperJs = read('src/utils/catalogUxHelpers.js');
  assert.ok(helperJs.includes("document.getElementById('view-auth')"));
  assert.ok(helperJs.includes("getComputedStyle(authView).display !== 'none'"));
  assert.ok(helperJs.includes('!onAuthPage'));
  assert.ok(helperJs.includes("btn.style.bottom = overlap > 0"));
});

test('Server sets Cross-Origin-Opener-Policy header on non-API HTML routes', () => {
  const serverTs = read('server.ts');
  assert.ok(serverTs.includes("'Cross-Origin-Opener-Policy', 'same-origin-allow-popups'"));
});

test('Refined landing layout flattens nested card wrapper and removes rainbow accent clutter', () => {
  const authHtml = read('src/templates/views/auth.html');
  assert.ok(!authHtml.includes('rp-auth-spectrum-strip'), 'rainbow bottom strip should be removed');
  assert.ok(!authHtml.includes('rp-auth-card-accent-bar'), 'rainbow top bar should be removed');

  const viewsCss = read('src/styles/views.css');
  assert.ok(viewsCss.includes('max-width: 1240px'), 'auth layout should use spacious 1240px desktop width');
  assert.match(
    viewsCss,
    /\.auth-features-showcase-wrap\s*\{[\s\S]*?background:\s*transparent;[\s\S]*?border:\s*none;/,
    'showcase wrapper should be flattened to avoid cards-within-cards clutter',
  );

  const polishCss = read('src/styles/theme-polish.css');
  assert.ok(!polishCss.includes('.rp-auth-spectrum-strip'), 'dead spectrum strip CSS should be removed');
  assert.ok(polishCss.includes('scroll-margin-top: 84px'), 'anchored sections should clear the sticky header');
});
