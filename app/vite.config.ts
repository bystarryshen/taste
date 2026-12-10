import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// The web app builds to dist/app and is served at /app/ (same path locally and on taste.starryshen.com).
// `--mode pages` reads .env.pages, where VITE_API_BASE points at the hosted API once it exists.
export default defineConfig({
  root: 'web',
  base: '/app/',
  envDir: '..',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: {
    outDir: '../dist/app',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://localhost:8787' },
  },
});
