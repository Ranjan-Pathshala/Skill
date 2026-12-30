import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'dist', 'assets');
if (!fs.existsSync(assetsDir)) {
  console.error('FAIL dist/assets not found — run `npm run build` first.');
  process.exit(1);
}

const files = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js') || f.endsWith('.css'));
const rows = files.map((name) => {
  const buf = fs.readFileSync(path.join(assetsDir, name));
  const gz = zlib.gzipSync(buf, { level: 6 }).byteLength;
  return {
    name,
    rawKb: Number((buf.byteLength / 1024).toFixed(1)),
    gzKb: Number((gz / 1024).toFixed(1)),
    isCss: name.endsWith('.css'),
  };
}).sort((a, b) => b.gzKb - a.gzKb);

console.log('Bundle Size Report (dist/assets):');
for (const r of rows.slice(0, 12)) {
  console.log(`  ${r.name.padEnd(46)} raw=${String(r.rawKb).padStart(7)} KB  gz=${String(r.gzKb).padStart(7)} KB`);
}

// Ratcheted hard regression ceilings (prevents silent future bundle bloat)
const MAX_SINGLE_JS_GZ_KB = 1150;
const MAX_TOTAL_JS_GZ_KB = 2150;
const MAX_TOTAL_CSS_GZ_KB = 130;
const TARGET_JS_GZ_KB = 350;

let failed = false;
const jsRows = rows.filter((r) => !r.isCss);
const cssRows = rows.filter((r) => r.isCss);
const totalJsGz = Number(jsRows.reduce((s, r) => s + r.gzKb, 0).toFixed(1));
const totalCssGz = Number(cssRows.reduce((s, r) => s + r.gzKb, 0).toFixed(1));
const largestJs = jsRows[0];

if (largestJs && largestJs.gzKb > MAX_SINGLE_JS_GZ_KB) {
  console.error(`FAIL Largest JS chunk (${largestJs.name}) exceeded ratcheted ceiling: ${largestJs.gzKb} KB gz > ${MAX_SINGLE_JS_GZ_KB} KB`);
  failed = true;
} else if (largestJs && largestJs.gzKb > TARGET_JS_GZ_KB) {
  console.log(`WARN Largest JS chunk (${largestJs.name}) is ${largestJs.gzKb} KB gz (ideal target <= ${TARGET_JS_GZ_KB} KB; split circular feature imports to shrink).`);
}

if (totalJsGz > MAX_TOTAL_JS_GZ_KB) {
  console.error(`FAIL Total JS exceeded ratcheted ceiling: ${totalJsGz} KB gz > ${MAX_TOTAL_JS_GZ_KB} KB`);
  failed = true;
}

if (totalCssGz > MAX_TOTAL_CSS_GZ_KB) {
  console.error(`FAIL Total CSS exceeded ratcheted ceiling: ${totalCssGz} KB gz > ${MAX_TOTAL_CSS_GZ_KB} KB`);
  failed = true;
}

if (!failed) {
  console.log(`PASS Bundle budget passed (largest JS=${largestJs?.gzKb || 0} KB gz, total JS=${totalJsGz} KB gz, total CSS=${totalCssGz} KB gz).`);
}
process.exit(failed ? 1 : 0);
