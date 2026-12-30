import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function countMatches(dirRel, extFilter, regex) {
  let total = 0;
  const walk = (d) => {
    const full = path.join(root, d);
    if (!fs.existsSync(full)) return;
    for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
      const rel = path.join(d, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') continue;
        walk(rel);
      } else if (extFilter(entry.name)) {
        const text = fs.readFileSync(path.join(root, rel), 'utf8');
        const matches = text.match(regex);
        if (matches) total += matches.length;
      }
    }
  };
  walk(dirRel);
  return total;
}

function countCircularFeaturePairs() {
  const dir = path.join(root, 'src', 'features');
  if (!fs.existsSync(dir)) return 0;
  const files = fs.readdirSync(dir).filter((f) => (f.endsWith('.js') || f.endsWith('.ts')) && !f.endsWith('.d.ts'));
  const fileSet = new Set(files);
  const edges = new Map();
  for (const f of files) {
    const content = fs.readFileSync(path.join(dir, f), 'utf8');
    const deps = new Set();
    const re = /from\s+['"]\.\/([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(content)) !== null) {
      let target = m[1];
      if (!fileSet.has(target)) {
        if (fileSet.has(`${target}.ts`)) target = `${target}.ts`;
        else if (fileSet.has(`${target}.js`)) target = `${target}.js`;
      }
      if (target !== f && fileSet.has(target)) deps.add(target);
    }
    edges.set(f, deps);
  }
  let pairs = 0;
  for (const [a, deps] of edges.entries()) {
    for (const b of deps) {
      if (a < b && edges.get(b)?.has(a)) pairs += 1;
    }
  }
  return pairs;
}

const report = {
  cssImportantCount: countMatches('src/styles', (n) => n.endsWith('.css'), /!important/g),
  templateInlineStyles: countMatches('src/templates', (n) => n.endsWith('.html'), /style="/g),
  templateInlineHandlers: countMatches('src/templates', (n) => n.endsWith('.html'), /\bon(?:click|change|input|submit)=/g),
  featureInnerHtmlWrites: countMatches('src/features', (n) => n.endsWith('.js') || n.endsWith('.ts'), /innerHTML\s*=/g),
  emptyCatchBlocks:
    countMatches('src', (n) => (n.endsWith('.js') || n.endsWith('.ts')) && !n.includes('.test.'), /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g) +
    countMatches('backend', (n) => n.endsWith('.gs'), /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g),
  circularFeaturePairs: countCircularFeaturePairs(),
  gasActions: countMatches('backend', (n) => n.endsWith('.gs'), /case\s+'[a-zA-Z0-9_]+'\s*:/g),
  gasLockService: countMatches('backend', (n) => n.endsWith('.gs'), /LockService\./g),
  gasCacheService: countMatches('backend', (n) => n.endsWith('.gs'), /CacheService\./g),
};

console.log('RP Skill Code Health Audit:');
for (const [k, v] of Object.entries(report)) {
  console.log(`  ${k.padEnd(26)} ${v}`);
}

