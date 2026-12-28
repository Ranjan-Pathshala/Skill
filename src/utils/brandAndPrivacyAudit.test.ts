import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function collectHtmlFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'dist', '.git', '.playwright-cli'].includes(entry.name)) {
        collectHtmlFiles(full, out);
      }
    } else if (entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

test('User-facing HTML templates never disclose backend or frontend stack names', () => {
  const forbidden = /\b(apps\s*script|google\s*sheets?|spreadsheet|code\.gs|google\s*drive|drive\s*api|gas\s*(backend|url|endpoint|proxy)|backend\s*api|frontend|github\s*pages|express|vite\b|node\.js|typescript|tailwind|esbuild|clasp|MailApp|UrlFetchApp|STAFF_ATTENDANCE|EMAIL_QUEUE)\b/i;
  const htmlFiles = [
    ...collectHtmlFiles(path.resolve(process.cwd(), 'src/templates')),
    path.resolve(process.cwd(), 'index.html'),
    path.resolve(process.cwd(), 'public/404.html'),
  ];
  const violations: string[] = [];
  for (const file of htmlFiles) {
    const rel = path.relative(process.cwd(), file);
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, idx) => {
      const t = line.trim();
      if (t.startsWith('<!--') || t.includes('script.google.com') || t.includes('drive.google.com') || t.includes('lh3.google')) {
        return;
      }
      if (forbidden.test(t)) {
        violations.push(`${rel}:${idx + 1}: ${t.slice(0, 120)}`);
      }
    });
  }
  assert.deepEqual(violations, []);
});

test('opsEnhancements and adminPanel status messages do not disclose internal backend/frontend names', () => {
  const ops = read('src/features/opsEnhancements.ts');
  assert.doesNotMatch(ops, /MailApp Quota:/);
  assert.doesNotMatch(ops, /EMAIL_QUEUE/);
  assert.doesNotMatch(ops, /Checking live Google Sheets/);
  assert.doesNotMatch(ops, /Apps Script UrlFetchApp/);
  assert.doesNotMatch(ops, /Deploy the latest backend\/Code\.gs/);

  const admin = read('src/features/adminPanel.js');
  assert.doesNotMatch(admin, /Redeploy Code\.gs/);
  assert.doesNotMatch(admin, /Static \/ GitHub Pages/);
  assert.doesNotMatch(admin, /Local Preview Server \(Apps Script\)/);
  assert.doesNotMatch(admin, /GitHub Pages readiness/);
});

test('Site name is unified to RP Skill | Ranjan Pathshala and logo.png replaces generic icons', () => {
  const indexHtml = read('index.html');
  assert.match(indexHtml, /<title>RP Skill \| Ranjan Pathshala<\/title>/);
  assert.match(indexHtml, /<meta property="og:title" content="RP Skill \| Ranjan Pathshala" \/>/);
  assert.match(indexHtml, /<meta property="og:url" content="https:\/\/[^"]+\/" \/>/);
  assert.match(indexHtml, /<meta property="og:image" content="https:\/\/[^"]+\/og-banner\.jpg" \/>/);
  assert.match(indexHtml, /<meta property="og:image:type" content="image\/jpeg" \/>/);
  assert.match(indexHtml, /<meta property="og:image:alt" content="RP Skill \| Ranjan Pathshala/);
  assert.match(indexHtml, /<meta name="twitter:image" content="https:\/\/[^"]+\/og-banner\.jpg" \/>/);
  assert.match(indexHtml, /<link rel="canonical" href="https:\/\/[^"]+\/" \/>/);
  assert.ok(fs.existsSync(path.resolve(process.cwd(), 'public/og-banner.jpg')));

  const manifest = JSON.parse(read('public/manifest.json')) as { theme_color?: string };
  assert.match(indexHtml, new RegExp(`content="${manifest.theme_color}" id="meta-theme-color"`));

  const shellHtml = read('src/templates/shell.html');
  assert.match(shellHtml, /<span class="brand-title">RP Skill \| Ranjan Pathshala<\/span>/);
  assert.match(shellHtml, /class="rp-orbit-core"><img src="\.\/logo\.png"/);
  assert.match(shellHtml, /RP Skill \| Ranjan Pathshala\. All Rights Reserved\./);
  assert.match(shellHtml, /data-rp-click="open-online-policy" data-rp-arg="terms"/);
  assert.match(shellHtml, /data-rp-click="open-online-policy" data-rp-arg="privacy"/);
  assert.match(shellHtml, /data-rp-click="open-online-policy" data-rp-arg="refund"/);
  assert.match(shellHtml, /class="rp-skip-link"/);

  const authHtml = read('src/templates/views/auth.html');
  assert.match(authHtml, /<h1 class="rp-auth-headline">RP Skill \| Ranjan Pathshala<\/h1>/);
  assert.doesNotMatch(authHtml, /<i class="fa-solid fa-eye password-toggle"/);

  const coreModals = read('src/templates/modals/core-modals.html');
  assert.match(coreModals, /id="test-modal-title">RP Skill \| Ranjan Pathshala</);
  assert.match(coreModals, /id="embedded-modal-img" src="data:image\/gif;base64,/);
  assert.match(coreModals, /id="shorthand-pad-lightbox-img" src="data:image\/gif;base64,/);

  const authJs = read('src/features/authAndNavigation.js');
  assert.match(authJs, /iconElem\.querySelector\('i'\)/);
});

test('Brand logo PNG is truly transparent and header CSS does not paint a white square box', () => {
  const buf = fs.readFileSync(path.resolve(process.cwd(), 'public/logo.png'));
  let p = 8;
  let trnsFirstByte: number | null = null;
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'tRNS') {
      trnsFirstByte = buf[p + 8];
      break;
    }
    p += 12 + len;
  }
  assert.equal(trnsFirstByte, 0, 'Expected logo.png palette background index 0 to have alpha 0');

  const componentsCss = read('src/styles/components.css');
  assert.match(componentsCss, /\.brand img\s*\{[^}]*background:\s*transparent;/);

  const polishCss = read('src/styles/theme-polish.css');
  assert.match(polishCss, /\[data-theme="dark"\]\s+#app-logo[\s\S]{0,120}background:\s*transparent;/);
});

test('Critical save flows surface errors instead of swallowing them silently', () => {
  const media = read('src/features/mediaAndDictation.js');
  assert.doesNotMatch(media, /apiCall\('saveTestHistory',\s*\{\s*\.\.\.payload,\s*_keepAliveOnNav:\s*true\s*\},\s*true\)\.catch\(\(\)\s*=>\s*\{\s*\}\)/);

  const admin = read('src/features/adminPanel.js');
  assert.doesNotMatch(admin, /apiCall\('saveAdminSuitePrefs',\s*\{\s*prefs:\s*prefsToSend\s*\},\s*true\)\.catch\(\(\)\s*=>\s*\{\s*\}\)/);
  assert.doesNotMatch(admin, /const maskedUrl = activeUrl/);

  const cbt = read('src/features/cbtArena.js');
  assert.match(cbt, /CBT result saved locally, but cloud sync failed/);

  const core = read('src/features/apiAndCore.js');
  assert.match(core, /failed to sync\. Please retry\./);
});

test('Filter selects and form controls have accessible labels', () => {
  const wordsHtml = read('src/templates/views/words.html');
  assert.match(wordsHtml, /id="words-category-filter"[^>]*aria-label="Filter words by category"/);
  assert.match(wordsHtml, /id="words-outline-reply-filter"[^>]*aria-label="Filter outline requests"/);

  const lbHtml = read('src/templates/views/batch-leaderboard.html');
  assert.match(lbHtml, /id="batch-lb-batch-select"[^>]*aria-label="Select batch"/);
  assert.match(lbHtml, /id="batch-lb-window-select"[^>]*aria-label="Select leaderboard time window"/);

  const dashHtml = read('src/templates/views/dashboard.html');
  assert.match(dashHtml, /id="dash-exam-goal-select"[^>]*aria-label="Select target exam goal"/);

  const mainTs = read('src/main.ts');
  assert.match(mainTs, /parentPrevLabel \|\|[\s\S]*selectFallback/);
});


