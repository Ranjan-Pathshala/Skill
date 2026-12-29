import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { rpSanitizeUrl } from './formatting.ts';

const ROOT = process.cwd();

test('rpSanitizeUrl allows safe relative assets and rejects dangerous schemes', () => {
  assert.equal(rpSanitizeUrl('./logo.png'), './logo.png');
  assert.equal(rpSanitizeUrl('../assets/icon.png'), '../assets/icon.png');
  assert.equal(rpSanitizeUrl('/api/media-proxy?id=123'), '/api/media-proxy?id=123');
  assert.equal(rpSanitizeUrl('https://example.com/file.pdf'), 'https://example.com/file.pdf');
  assert.equal(rpSanitizeUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(rpSanitizeUrl('javascript:alert(1)'), '');
  assert.equal(rpSanitizeUrl('  JaVaScRiPt:alert(1)'), '');
  assert.equal(rpSanitizeUrl('vbscript:msgbox(1)'), '');
  assert.equal(rpSanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(rpSanitizeUrl('data:image/svg+xml,<svg onload=alert(1)>'), '');
  assert.equal(rpSanitizeUrl('//evil.example/x.js'), '');
});

test('backend/Code.gs enforces OTP lockout, constant-time password check, uniform reset response, full-key SHA-256 auth cache, and safe URL/sheet inputs', () => {
  const code = fs.readFileSync(path.join(ROOT, 'backend/Code.gs'), 'utf8');

  // Constant-time password compare
  assert.match(code, /return timingSafeEqualStr_\(expected, stored\);/);
  assert.match(code, /return timingSafeEqualStr_\(raw, stored\);/);

  // formatDriveUrl blocks unsafe schemes
  assert.match(code, /if \(\/\^\(javascript\|vbscript\|data:text\\\/html\|data:image\\\/svg\)\/i\.test\(strUrl\)\) return '';/);

  // handleForgetPassword returns uniform message without leaking userId/email
  const forgetStart = code.indexOf('function handleForgetPassword(');
  const forgetEnd = code.indexOf('function handleUpdateProfile(');
  const forgetBody = code.slice(forgetStart, forgetEnd);
  assert.ok(!forgetBody.includes("message: '6-digit Password Reset OTP has been sent to ' + email"), 'handleForgetPassword should not leak account existence via email message');

  // Drive auth cache key hashes full fileId/rawUrl with SHA-256 (no 180-char slice or MD5)
  assert.ok(!code.includes("String(fileId || rawUrl).slice(0, 180)"), 'FILE_AUTH_OK_ must not truncate fileId/rawUrl before hashing');
  assert.match(code, /authCacheKey = 'FILE_AUTH_OK_' \+ computeSha256Hex\(rawAuthSig\)\.slice\(0, 40\);/);

  // Signup OTP verification strictly uses MFA_OTP_ and clears pending.otpCode on lockout
  assert.ok(!code.includes("cache.get('MFA_OTP_' + pending.userId) || pending.otpCode"), 'Signup OTP verification must not fall back to pending.otpCode');
  assert.match(code, /pending\.otpCode = '';/);

  // Book save rejects unsafe URLs
  assert.match(code, /Invalid or unsafe cover image URL scheme\./);
  assert.match(code, /Invalid or unsafe eBook PDF URL scheme\./);

  // Staff attendance sanitizes shiftTag, notes, and staffName
  assert.match(code, /var shiftTag = sanitizeInput\(String\(payload\.shiftTag/);
  assert.match(code, /staffName = sanitizeInput\(staffName\);/);
});

test('frontend escapes empty-state onclick, sanitizes inline reader images and maintenance tabs, validates YouTube IDs, syncs theme background, and clears logout locks', () => {
  const api = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');
  const typing = fs.readFileSync(path.join(ROOT, 'src/features/typingAndEvaluation.js'), 'utf8');
  const media = fs.readFileSync(path.join(ROOT, 'src/features/mediaAndDictation.js'), 'utf8');
  const nav = fs.readFileSync(path.join(ROOT, 'src/features/authAndNavigation.js'), 'utf8');
  const boot = fs.readFileSync(path.join(ROOT, 'public/boot-theme.js'), 'utf8');
  const shim = fs.readFileSync(path.join(ROOT, 'src/core/storageShim.ts'), 'utf8');

  // Empty state CTA escapes onclick attribute (fixes broken quote in Live Tests Reset All Filters button)
  assert.match(api, /onclick="\$\{window\.escapeHtml\(actionOnClick\)\}"/);

  // Theme consistency across boot, shim, apply, and toggle
  assert.match(boot, /rp_theme_pref_v1/);
  assert.match(boot, /prefers-color-scheme: dark/);
  assert.match(shim, /rp_theme_pref_v1/);
  assert.match(api, /document\.documentElement\.style\.background = normalized === 'dark' \? '#0f172a' : '#f8fafc';/);
  assert.match(api, /localStorage\.setItem\('rp_theme_pref_v1', next\)/);

  // Logout clears scroll lock and forces loader off
  assert.match(api, /document\.documentElement\.classList\.remove\('rp-modal-scroll-locked'\);/);
  assert.match(api, /showLoader\(false, true\);/);

  // YouTube videoId strict validation + reject malformed + rpSanitizeUrl on getUniversalUrl output
  assert.match(typing, /if \(!\/\^\[A-Za-z0-9_-\]\{6,20\}\$\/\.test\(cleanId\)\) \{/);
  assert.match(typing, /const safeFinal = rpSanitizeUrl\(processedUrl\);/);

  // Canonical window.rpSanitizeUrl binding (no weak duplicate fallback allowing //evil.example or breaking ./logo.png)
  const fees = fs.readFileSync(path.join(ROOT, 'src/features/feesAndBilling.js'), 'utf8');
  assert.match(fees, /window\.rpSanitizeUrl = rpSanitizeUrl;/);
  assert.ok(!fees.includes("if (/^https?:\\/\\//i.test(s) || s.startsWith('/')) return s;"), 'feesAndBilling.js must not define weak duplicate window.rpSanitizeUrl');

  // Inline image reader sanitizes imgSrc
  assert.match(media, /const safeImgSrc = typeof rpSanitizeUrl === 'function' \? rpSanitizeUrl\(imgSrc\)/);

  // Maintenance screen validates tab keys and escapes icon/label
  assert.match(nav, /Object\.prototype\.hasOwnProperty\.call\(TAB_DISPLAY_META, t\)/);
  assert.match(nav, /<i class="\$\{escapeHtml\(m\.icon\)\}"><\/i> Open \$\{escapeHtml\(m\.label\)\}/);
});

test('boot splash styles, recovery guard reset, hero image weights, label index, and re-login scroll unlock are in place', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const layoutCss = fs.readFileSync(path.join(ROOT, 'src/styles/layout.css'), 'utf8');
  const bootRecovery = fs.readFileSync(path.join(ROOT, 'public/boot-recovery.js'), 'utf8');
  const mainTs = fs.readFileSync(path.join(ROOT, 'src/main.ts'), 'utf8');
  const api = fs.readFileSync(path.join(ROOT, 'src/features/apiAndCore.js'), 'utf8');

  // Inline bar dimensions on boot splash + dark-mode recovery styling in layout.css (keeps index.html free of <style> blocks)
  assert.ok(!/<style[\s>]/i.test(indexHtml), 'index.html must not contain inline <style> blocks');
  assert.match(indexHtml, /class="rp-boot-bar"[^>]*style="[^"]*width:164px/);
  assert.match(layoutCss, /html\[data-theme="dark"\] #rp-boot-recovery-box/);

  // Boot recovery guard clears after a clean load so future updates can auto-recover
  assert.match(bootRecovery, /sessionStorage\.removeItem\('rp_entry_recover_once'\)/);

  // Accessibility pass indexes label[for] once instead of querying document per input
  assert.match(mainTs, /const labelForIds = new Set<string>\(\);/);
  assert.match(mainTs, /if \(el\.id && labelForIds\.has\(el\.id\)\) continue;/);

  // Re-login modal restore also clears scroll-lock on html/body
  const restoreStart = api.indexOf('export function restorePortalModalsForAuthenticatedSession()');
  const restoreBody = api.slice(restoreStart, restoreStart + 700);
  assert.match(restoreBody, /document\.documentElement\.classList\.remove\('rp-modal-scroll-locked'\);/);
  assert.match(restoreBody, /document\.documentElement\.style\.overflow = '';/);

  // Hero background JPEGs stay lean (<= 160 KB each)
  const imgDir = path.join(ROOT, 'src/assets/images');
  const heroFiles = fs.readdirSync(imgDir).filter((f) => f.endsWith('.jpg'));
  assert.ok(heroFiles.length > 0, 'Expected hero JPEG assets to exist');
  for (const file of heroFiles) {
    const sizeBytes = fs.statSync(path.join(imgDir, file)).size;
    assert.ok(sizeBytes <= 160 * 1024, `${file} is too large (${Math.round(sizeBytes / 1024)} KB)`);
  }
});
