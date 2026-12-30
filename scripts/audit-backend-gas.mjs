import fs from 'node:fs';
import path from 'node:path';

const target = path.resolve(process.cwd(), 'backend', 'Code.gs');
if (!fs.existsSync(target)) {
  console.error('FAIL backend/Code.gs not found.');
  process.exit(1);
}

const lines = fs.readFileSync(target, 'utf8').split(/\r?\n/);

const checks = [
  { key: 'getDataRange', regex: /\.getDataRange\s*\(/ },
  { key: 'lockService', regex: /LockService\./ },
  { key: 'cacheService', regex: /CacheService\./ },
  { key: 'urlFetchApp', regex: /UrlFetchApp\./ },
  { key: 'mailCalls', regex: /\b(?:MailApp|GmailApp)\./ },
  { key: 'driveCalls', regex: /\bDriveApp\./ },
  { key: 'emptyCatch', regex: /catch\s*(?:\([^)]*\))?\s*\{\s*\}/ },
  { key: 'actions', regex: /case\s+'[a-zA-Z0-9_]+'\s*:/ },
];

const results = {};
for (const c of checks) results[c.key] = [];

lines.forEach((line, idx) => {
  for (const c of checks) {
    if (c.regex.test(line)) results[c.key].push(idx + 1);
  }
});

console.log(`RP Skill Google Apps Script Audit (backend/Code.gs, ${lines.length} lines):`);
for (const c of checks) {
  const sample = results[c.key].slice(0, 6).join(', ');
  console.log(`  ${c.key.padEnd(16)} ${String(results[c.key].length).padStart(4)}${sample ? `  (first lines: ${sample})` : ''}`);
}

const ratio = results.actions.length > 0 ? (results.lockService.length / results.actions.length) * 100 : 0;
console.log(`  lockCoverage     ${ratio.toFixed(1)}% of switch actions`);
console.log('Recommendation: cache sheet rows per request to cut getDataRange() reads and expand LockService on concurrent write actions.');
