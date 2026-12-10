// Assembles the static site around the built app, giving the exact tree GitHub Pages serves at the root of taste.starryshen.com:
//   dist/index.html            landing      (from ../site)
//   dist/privacy/index.html    privacy      (from ../site)
//   dist/terms/index.html      terms        (from ../site)
//   dist/assets/design/        tokens + fonts (from web/src/design, synced from ../design)
//   dist/app/                  the web app  (from `vite build`)

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const siteDir = join(appDir, '..', 'site');
const dist = join(appDir, 'dist');

if (!existsSync(join(dist, 'app', 'index.html'))) {
  console.error('[build-site] dist/app is missing; run `vite build` first.');
  process.exit(1);
}
if (!existsSync(siteDir)) {
  console.error('[build-site] ../site is missing.');
  process.exit(1);
}

// Clear everything except the freshly built app.
for (const entry of readdirSync(dist)) {
  if (entry !== 'app') rmSync(join(dist, entry), { recursive: true, force: true });
}

cpSync(siteDir, dist, { recursive: true, filter: (src) => !/(^|\/)\.DS_Store$/.test(src) && !src.endsWith('README.md') && !src.endsWith('site.config.json') });
mkdirSync(join(dist, 'assets'), { recursive: true });
cpSync(join(appDir, 'web/src/design'), join(dist, 'assets/design'), { recursive: true });
cpSync(join(appDir, 'web/public/favicon.svg'), join(dist, 'favicon.svg'));
cpSync(join(appDir, 'web/src/data/pairs.json'), join(dist, 'assets/pairs.json'));

// GitHub Pages: serve files as-is (no Jekyll), and a friendly 404.
writeFileSync(join(dist, '.nojekyll'), '');
// Custom domain for GitHub Pages.
writeFileSync(join(dist, 'CNAME'), 'taste.starryshen.com\n');
// The 404 page is served at any missing path, so its relative links need a fixed base.
if (!existsSync(join(dist, '404.html')) && existsSync(join(dist, 'index.html'))) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8').replace(/<head>/i, '<head>\n<base href="/">');
  writeFileSync(join(dist, '404.html'), html);
}

const pages = ['index.html', 'privacy/index.html', 'terms/index.html'].filter((p) => !existsSync(join(dist, p)));
if (pages.length) console.warn(`[build-site] missing pages: ${pages.join(', ')}`);
console.log('[build-site] dist/ is ready: site at /, app at /app/ (taste.starryshen.com)');
