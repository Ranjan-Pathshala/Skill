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

test('Two-tier site footer uses unified responsive styling and preserves required IDs and links', () => {
  const shellHtml = read('src/templates/shell.html');
  const polishCss = read('src/styles/theme-polish.css');
  const componentsCss = read('src/styles/components.css');
  const mountShellTs = read('src/templates/mountShell.ts');
  const apiJs = read('src/features/apiAndCore.js');
  const dashJs = read('src/features/dashboardAndProfile.js');

  assert.ok(shellHtml.includes('class="rp-site-footer"'));
  assert.ok(shellHtml.includes('class="rp-footer-inner"'));
  assert.ok(shellHtml.includes('class="rp-footer-brand"'));
  assert.ok(polishCss.includes('max-width: 1240px'));
  assert.ok(polishCss.includes('grid-template-columns: 1fr auto 1fr auto 1fr'));
  assert.ok(!polishCss.includes('justify-content: flex-start;\n    gap: 8px;'), 'mobile footer legal links should center cleanly');
  assert.ok(!componentsCss.includes('flex-wrap: nowrap !important; white-space: nowrap !important; gap: 6px !important;'), 'legacy mobile footer override must stay removed');
  assert.ok(mountShellTs.includes('Number.isFinite(Number(parsed.activeUsers))'), 'mountShell must hydrate cached 0 without dash-to-zero flash');
  assert.ok(!apiJs.includes('Math.max(1, Number(resolvedDashStats.activeUsers'), 'apiAndCore must not clamp authoritative server 0 to 1');
  assert.ok(!apiJs.includes('Math.max(1, Number(hydrated.activeUsers'), 'apiAndCore cache hydration must not clamp 0 to 1');
  assert.ok(!dashJs.includes('Math.max(1, Number(resolvedFooter.activeUsers'), 'dashboard must not clamp authoritative server 0 to 1');
});

test('Navigation history and clipboard copy controls handle restricted browsers safely', () => {
  const authNavJs = read('src/features/authAndNavigation.js');
  const feesJs = read('src/features/feesAndBilling.js');
  const mediaJs = read('src/features/mediaAndDictation.js');

  assert.match(authNavJs, /try\s*\{\s*if\s*\(pushHistory\)\s*\{\s*history\.pushState/);
  assert.ok(feesJs.includes('data-copy-upi="'), 'UPI copy button must use data attribute instead of inline JS string interpolation');
  assert.ok(feesJs.includes('.catch(()=>showToast('), 'UPI copy button must catch clipboard rejections');
  assert.ok(mediaJs.includes("navigator.clipboard.writeText(u).then(()=>showToast('Link copied!')).catch("), 'Attached link copy button must catch clipboard rejections');
});

