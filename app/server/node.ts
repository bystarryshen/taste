// Local server: the API plus the built website and app, served the way GitHub Pages will
// serve them (at the root, as on taste.starryshen.com). Run with `pnpm start` (builds first) or `pnpm serve`.

import { existsSync, statSync } from 'node:fs';
import { join, relative, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from './app';
import { loadConfig, type Env } from './config';
import { randomId } from './crypto';

const appDir = resolve(fileURLToPath(new URL('..', import.meta.url)));
const envFile = join(appDir, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig(process.env as Env);
if (!config.sessionSecret) {
  config.sessionSecret = randomId(32);
  if (config.pinterest) {
    console.warn('[server] SESSION_SECRET is not set; using a temporary one. Pinterest connections will end when the server restarts.');
  }
}

const app = createApp(() => config);
const BASE = ''; // the site lives at the domain root (taste.starryshen.com)
const dist = join(appDir, 'dist');
const distRel = relative(process.cwd(), dist) || '.';

// GitHub Pages redirects /folder to /folder/; do the same.
app.get(`${BASE}/*`, async (c, next) => {
  const path = c.req.path.slice(BASE.length);
  if (!path.endsWith('/') && !extname(path)) {
    const candidate = join(dist, path);
    if (existsSync(candidate) && statSync(candidate).isDirectory()) return c.redirect(`${c.req.path}/`, 301);
  }
  await next();
});

// HTML must always be revalidated so a rebuild shows up on reload; hashed assets can be cached.
app.use(`${BASE}/*`, async (c, next) => {
  await next();
  const type = c.res.headers.get('content-type') ?? '';
  if (type.includes('text/html')) c.res.headers.set('Cache-Control', 'no-cache');
});

app.use(
  `${BASE}/*`,
  serveStatic({
    root: distRel,
    rewriteRequestPath: (p) => p.slice(BASE.length) || '/',
  }),
);

app.notFound((c) => c.text('Not found', 404));

const port = Number(process.env.PORT || 8787);
if (!existsSync(join(dist, 'index.html'))) {
  console.warn('[server] app/dist is missing. Run `pnpm build` (or `pnpm start`) to build the site and app.');
}

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  const mode = config.pinterest ? `Pinterest ${config.env} API` : 'demo mode only (no Pinterest keys in app/.env)';
  console.log(`\nTaste is running: ${mode}`);
  console.log(`  Website  http://localhost:${port}${BASE}/`);
  console.log(`  App      http://localhost:${port}${BASE}/app/`);
  console.log(`  API      http://localhost:${port}/api/status\n`);
});
