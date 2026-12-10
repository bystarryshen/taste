// Builds the website's Privacy and Terms pages from the CEO's text in ../docs:
//   docs/PRIVACY.md -> site/privacy/index.html
//   docs/TERMS.md   -> site/terms/index.html
// The contact email comes from site/site.config.json ("contactEmail"). Until it's filled in, the pages show a
// visible placeholder, and publish.sh refuses to publish.
// If ../docs is missing (e.g. in the public repo), the committed HTML is kept as it is.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(appDir, '..');
const docs = join(root, 'docs');
const site = join(root, 'site');

if (!existsSync(docs)) {
  console.log('[build-docs] ../docs not found; keeping the existing privacy and terms pages.');
  process.exit(0);
}

const config = JSON.parse(readFileSync(join(site, 'site.config.json'), 'utf8'));
const email = String(config.contactEmail ?? '').trim();
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const contactHtml = email ? `<a href="mailto:${esc(email)}">${esc(email)}</a>` : '<mark class="todo">[contact email to be added]</mark>';

const header = (up) => `<header class="wrap top">
  <a class="brand" href="${up}" aria-label="Taste home"><span class="lenses" aria-hidden="true"><span class="lens one"></span><span class="lens two"></span></span><span class="wm">Taste</span></a>
  <a class="st-btn st-btn--primary" href="${up}app/">Open the app</a>
</header>`;

export const footer = (up) => `<footer><div class="wrap">
  <a class="brand" href="${up}"><span class="lenses" aria-hidden="true"><span class="lens one"></span><span class="lens two"></span></span><span class="wm">Taste</span></a>
  <nav aria-label="Footer"><a href="${up}privacy/">Privacy</a><a href="${up}terms/">Terms</a>${email ? `<a href="mailto:${esc(email)}">Contact</a>` : ''}</nav>
  <p class="made">Made by Starry Shen. Taste is not affiliated with or endorsed by Pinterest.</p>
</div></footer>`;

function page({ src, out, rowTitle, title, description }) {
  let md = readFileSync(join(docs, src), 'utf8');
  // The first heading becomes the chart-row title; "Last updated" becomes the small line under it.
  md = md.replace(/^# .*\n+/, '');
  let updated = '';
  md = md.replace(/^Last updated:?\s*(.+)\n+/m, (_, d) => {
    updated = d.trim();
    return '';
  });
  const body = marked
    .parse(md, { gfm: true, async: false })
    .replaceAll('{{CONTACT_EMAIL}}', contactHtml)
    .replace(/<a href="(https?:\/\/[^"]+)">/g, '<a href="$1" rel="noopener">')
    .replace(/<table>/g, '<div class="table"><table>')
    .replace(/<\/table>/g, '</table></div>');
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../assets/design/tokens.css">
<link rel="stylesheet" href="../assets/site.css">
</head>
<body>
<!-- Generated from docs/${src} by app/scripts/build-docs.mjs. Edit the markdown, not this file. -->
${header('../')}
<main class="wrap">
  <article class="doc">
    <h1 class="row">${esc(rowTitle)}</h1>
    ${updated ? `<p class="updated">Last updated ${esc(updated)}</p>` : ''}
    ${body}
  </article>
</main>
${footer('../')}
</body>
</html>
`;
  mkdirSync(join(site, dirname(out)), { recursive: true });
  writeFileSync(join(site, out), html);
}

// Landing: generated from the Designer's design/mock/landing.html, with its paths pointed at the site's own copies.
const mock = join(root, 'design', 'mock', 'landing.html');
if (existsSync(mock)) {
  let html = readFileSync(mock, 'utf8');
  const rewrites = [
    ['../brand/icons/', 'assets/icons/'],
    ['../tokens.css', 'assets/design/tokens.css'],
    ['../brand/fonts/', 'assets/design/brand/fonts/'],
    ['../card/ref/sample-0.png', 'assets/sample-study.jpg'],
    ['../drills/pairs.json', 'assets/pairs.json'],
    ['url(../${e.src})', 'url(app/${e.src})'],
  ];
  for (const [from, to] of rewrites) html = html.split(from).join(to);
  html = email
    ? html.replaceAll('{{CONTACT_EMAIL}}', esc(email))
    : html.replace(/<a href="mailto:\{\{CONTACT_EMAIL\}\}">Contact<\/a>/g, '').replaceAll('{{CONTACT_EMAIL}}', '');
  const leftovers = [...html.matchAll(/["'(]\.\.\/[^"')]+/g)].map((m) => m[0].slice(1));
  if (leftovers.length) console.warn(`[build-docs] landing still points outside the site: ${leftovers.join(', ')}`);
  html = html.replace(/<head>/i, '<head>\n<!-- Generated from design/mock/landing.html by app/scripts/build-docs.mjs. Edit the mock, not this file. -->');
  writeFileSync(join(site, 'index.html'), html);
}

page({ src: 'PRIVACY.md', out: 'privacy/index.html', rowTitle: 'Privacy', title: 'Privacy policy · Taste', description: 'How Taste handles your data and your Pinterest account.' });
page({ src: 'TERMS.md', out: 'terms/index.html', rowTitle: 'Terms', title: 'Terms of use · Taste', description: 'The terms for using Taste.' });
console.log(`[build-docs] landing, privacy and terms pages built${email ? '' : ' (contact email not set yet: site/site.config.json)'}`);
