// Copies the Designer's source files from ../design into the app, so the app folder is
// self-contained (it is what gets published). Run automatically before dev and build.
//   design/tokens.css            -> web/src/design/tokens.css
//   design/brand/fonts/*         -> web/src/design/brand/fonts/
//   design/drills/pairs.json     -> web/src/data/pairs.json (image paths rewritten)
//   images used by the pairs     -> web/public/drills/<name>.jpg (resized with macOS `sips`)
// If ../design is missing (for example in the published repo), the committed copies are used.

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const design = join(appDir, '..', 'design');

if (!existsSync(design)) {
  console.log('[sync-design] ../design not found; using the copies already in the app.');
  process.exit(0);
}

const newer = (src, dst) => !existsSync(dst) || statSync(src).mtimeMs > statSync(dst).mtimeMs;
const ensure = (p) => mkdirSync(dirname(p), { recursive: true });
let changed = 0;

function copy(src, dst) {
  if (!existsSync(src)) return;
  if (newer(src, dst)) {
    ensure(dst);
    copyFileSync(src, dst);
    changed++;
  }
}

// tokens + fonts
copy(join(design, 'tokens.css'), join(appDir, 'web/src/design/tokens.css'));
const fontsDir = join(design, 'brand/fonts');
if (existsSync(fontsDir)) {
  for (const f of readdirSync(fontsDir)) {
    if (/\.(woff2?|ttf|otf|txt|md)$/i.test(f)) copy(join(fontsDir, f), join(appDir, 'web/src/design/brand/fonts', f));
  }
}

// drill pairs + their images
const pairsSrc = join(design, 'drills/pairs.json');
if (existsSync(pairsSrc)) {
  const pairs = JSON.parse(readFileSync(pairsSrc, 'utf8'));
  for (const p of pairs.pairs ?? []) {
    for (const o of p.options ?? []) {
      for (const e of o.els ?? []) {
        if (e.t !== 'img' || !e.src || e.src.startsWith('drills/')) continue;
        const from = join(design, e.src);
        const name = basename(e.src, extname(e.src)) + '.jpg';
        const to = join(appDir, 'web/public/drills', name);
        if (existsSync(from) && newer(from, to)) {
          ensure(to);
          execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '1000', from, '--out', to], { stdio: 'ignore' });
          changed++;
        }
        e.src = `drills/${name}`;
      }
    }
  }
  const out = join(appDir, 'web/src/data/pairs.json');
  const json = JSON.stringify(pairs, null, 1);
  if (!existsSync(out) || readFileSync(out, 'utf8') !== json) {
    ensure(out);
    writeFileSync(out, json);
    changed++;
  }
}

// brand icons -> website and app
const iconsDir = join(design, 'brand/icons');
if (existsSync(iconsDir)) {
  for (const f of readdirSync(iconsDir)) {
    if (/\.(svg|png)$/i.test(f)) copy(join(iconsDir, f), join(appDir, '..', 'site/assets/icons', f));
  }
  copy(join(iconsDir, 'favicon.svg'), join(appDir, 'web/public/favicon.svg'));
  for (const f of ['icon-180.png', 'icon-192.png', 'icon-512.png']) copy(join(iconsDir, f), join(appDir, 'web/public', f));
}

// site/assets/sample-study.jpg is a card rendered by the app's own renderer (lib/card.ts) from
// design/card/samples.json study 0, saved once as JPEG q88. It isn't regenerated at build (it needs a browser).

console.log(`[sync-design] ${changed ? `${changed} file(s) updated from ../design` : 'up to date'}`);
