#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'dist', 'assets');
if (!fs.existsSync(assetsDir)) {
  console.error('dist/assets not found. Run `npm run build` first.');
  process.exit(1);
}

const files = fs.readdirSync(assetsDir).filter((f) => /\.(js|css)$/.test(f));
const rows = files.map((file) => {
  const full = path.join(assetsDir, file);
  const buf = fs.readFileSync(full);
  const gz = zlib.gzipSync(buf, { level: 6 }).length;
  const kind = file.endsWith('.css') ? 'CSS' : 'JS';
  return { file, kind, raw: buf.length, gz };
});

const totals = {
  JS: { raw: 0, gz: 0 },
  CSS: { raw: 0, gz: 0 },
};
for (const r of rows) {
  totals[r.kind].raw += r.raw;
  totals[r.kind].gz += r.gz;
}

const fmtKb = (n) => `${(n / 1024).toFixed(1)} KB`;
const fmtPct = (part, total) => (total > 0 ? `${((part / total) * 100).toFixed(1)}%` : '0.0%');

console.log('RP Skill — Build Bundle Breakdown (dist/assets)');
console.log('-----------------------------------------------------------------------');
for (const kind of ['JS', 'CSS']) {
  const list = rows.filter((r) => r.kind === kind).sort((a, b) => b.gz - a.gz);
  console.log(`\n${kind} Total: ${fmtKb(totals[kind].raw)} raw / ${fmtKb(totals[kind].gz)} gz (${list.length} file(s))`);
  for (const r of list.slice(0, 20)) {
    console.log(
      `  ${r.file.padEnd(40)} ${fmtKb(r.raw).padStart(10)} raw  ${fmtKb(r.gz).padStart(10)} gz  ${fmtPct(r.gz, totals[kind].gz).padStart(6)}`
    );
  }
}
console.log('\n-----------------------------------------------------------------------');
