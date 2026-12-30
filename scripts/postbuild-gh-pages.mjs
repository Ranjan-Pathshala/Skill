import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
if (!fs.existsSync(distDir)) {
  console.error('[postbuild-gh-pages] dist/ directory not found.');
  process.exit(1);
}
const indexHtml = path.join(distDir, 'index.html');
const fallbackHtml = path.join(distDir, '404.html');
const nojekyll = path.join(distDir, '.nojekyll');

if (fs.existsSync(indexHtml)) {
  fs.copyFileSync(indexHtml, fallbackHtml);
}
fs.writeFileSync(nojekyll, '');
console.log('[postbuild-gh-pages] Prepared dist/404.html and dist/.nojekyll for GitHub Pages.');
