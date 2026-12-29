import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
let failures = 0;

function readRel(relPath) {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

// 1. Canonical naming glossary consistency across shell, dashboard, and admin templates
const canonicalChecks = [
  { file: 'src/templates/shell.html', expected: 'Batch Monitor &amp; Communication' },
  { file: 'src/templates/shell.html', expected: 'Help Desk &amp; Contacts' },
  { file: 'src/templates/shell.html', expected: 'Batch Leaderboard' },
  { file: 'src/templates/dashboard-check', skip: true },
  { file: 'src/templates/views/dashboard.html', expected: 'Results &amp; History' },
  { file: 'src/templates/views/admin.html', expected: 'Batch Leaderboard' },
  { file: 'src/templates/views/admin.html', expected: 'Alerts &amp; Telegram' },
  { file: 'src/templates/views/admin.html', expected: 'Help Desk Tickets' },
];

for (const chk of canonicalChecks) {
  if (chk.skip) continue;
  const content = readRel(chk.file);
  if (!content.includes(chk.expected)) {
    console.error(`FAIL Missing canonical label "${chk.expected}" in ${chk.file}`);
    failures += 1;
  }
}
if (failures === 0) {
  console.log('PASS Canonical naming glossary checks passed');
}

// 2. Scan HTML templates for risky hardcoded dark inline text colors without CSS vars
const templateDirs = ['src/templates/views', 'src/templates/modals'];
const riskyHexRe = /color\s*:\s*#(?:92400e|065f46|1e293b|0f172a|334155)\b/i;
const allowedIdsOrContext = [
  'official-certificate-printable-stage',
  'global-watermark-layer',
  'background: #fbbf24',
  'background:#fbbf24',
  'background: #fff',
  'background:#fff',
  'background: white',
  'background:#f8fafc',
  'background: #f8fafc',
];
const riskyHits = [];

for (const relDir of templateDirs) {
  const fullDir = path.join(root, relDir);
  if (!fs.existsSync(fullDir)) continue;
  for (const name of fs.readdirSync(fullDir)) {
    if (!name.endsWith('.html')) continue;
    const relFile = path.join(relDir, name);
    const lines = readRel(relFile).split(/\r?\n/);
    let inCert = false;
    lines.forEach((line, idx) => {
      if (line.includes('official-certificate-printable-stage')) inCert = true;
      if (inCert) {
        if (line.includes('</section>') || line.includes('id="certificate-')) inCert = false;
        return;
      }
      if (!riskyHexRe.test(line)) return;
      if (allowedIdsOrContext.some((tok) => line.toLowerCase().includes(tok.toLowerCase()))) return;
      riskyHits.push(`${relFile}:${idx + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
}

if (riskyHits.length > 0) {
  console.error(`FAIL Found ${riskyHits.length} risky hardcoded dark inline text color(s):`);
  riskyHits.slice(0, 10).forEach((h) => console.error(`  ${h}`));
  failures += 1;
} else {
  console.log('PASS Zero risky hardcoded dark inline text colors in templates');
}

process.exit(failures > 0 ? 1 : 0);
