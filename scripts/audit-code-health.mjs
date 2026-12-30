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

const report = {
  cssImportantCount: countMatches('src/styles', (n) => n.endsWith('.css'), /!important/g),
  templateInlineStyles: countMatches('src/templates', (n) => n.endsWith('.html'), /style="/g),
  templateInlineHandlers: countMatches('src/templates', (n) => n.endsWith('.html'), /\bon(?:click|change|input|submit)=/g),
  featureInnerHtmlWrites: countMatches('src/features', (n) => n.endsWith('.js') || n.endsWith('.ts'), /innerHTML\s*=/g),
  emptyCatchBlocks:
    countMatches('src', (n) => (n.endsWith('.js') || n.endsWith('.ts')) && !n.includes('.test.'), /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g) +
    countMatches('backend', (n) => n.endsWith('.gs'), /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g),
  gasActions: countMatches('backend', (n) => n.endsWith('.gs'), /case\s+'[a-zA-Z0-9_]+'\s*:/g),
  gasLockService: countMatches('backend', (n) => n.endsWith('.gs'), /LockService\./g),
  gasCacheService: countMatches('backend', (n) => n.endsWith('.gs'), /CacheService\./g),
};

console.log('RP Skill Code Health Audit:');
for (const [k, v] of Object.entries(report)) {
  console.log(`  ${k.padEnd(26)} ${v}`);
}
