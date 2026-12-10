// `pnpm dev`: API server (with reload) on :8787 and the Vite dev server (hot reload) on :5173.
// For the production-like single server, use `pnpm start` instead.
import { spawn, execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [join(appDir, 'scripts/sync-design.mjs')], { stdio: 'inherit', cwd: appDir });

const bin = (name) => join(appDir, 'node_modules', '.bin', name);
const procs = [
  spawn(bin('tsx'), ['watch', 'server/node.ts'], { cwd: appDir, stdio: 'inherit' }),
  spawn(bin('vite'), [], { cwd: appDir, stdio: 'inherit' }),
];
console.log('\nDev app: http://localhost:5173/app/  (API on :8787; the website needs `pnpm build` first)\n');

const stop = () => {
  for (const p of procs) p.kill('SIGTERM');
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => code && stop());
