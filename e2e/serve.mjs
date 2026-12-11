/**
 * The app for browser checks: the API and the built web app, on their own database (nazva_e2e) and
 * uploads folder. It is migrated and re-seeded (wiped) every time it starts.
 * Used by `npm run e2e` (playwright.config.ts) and by hand: `npm run e2e:serve`, then `node e2e/dia.mjs walk`.
 * Ctrl-C stops both servers.
 *
 * The servers stay in this script's process group and run as plain `node` processes (no npx in between):
 * whoever stops this script by killing its group (Playwright does) then stops them too, and nothing is left
 * holding its output open, which would make that caller wait forever.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const WEB = 'http://localhost:5173';
const env = {
  ...process.env,
  // Its own database: never your dev one.
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://nazva:nazva@localhost:5432/nazva_e2e',
  PORT: '3100',
  PUBLIC_URL: WEB,
  PAYMENT_PROVIDER: 'mock-plata',
  VITE_DEV_TOOLS: 'true', // the fake bank's page is part of the built app here
  EMAIL_PROVIDER: 'mock',
  OWNER_EMAIL: 'owner@example.com',
  DEV_SHOW_OTP: 'true',
  JOBS_ENABLED: 'false',
  UPLOADS_DIR: mkdtempSync(join(tmpdir(), 'nazva-e2e-uploads-')),
};

const children = [];
const stop = () => children.forEach((c) => c.kill('SIGTERM'));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stop(); process.exit(0); });
process.on('exit', stop);

const step = (cwd, cmd, args) => {
  const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
const start = (cwd, args) => {
  const c = spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
  c.on('exit', (code) => { if (code) { console.error(`${args.join(' ')} stopped (${code})`); process.exit(code); } });
  children.push(c);
};

step('server', 'npx', ['prisma', 'migrate', 'deploy']);
step('server', 'npx', ['tsx', 'prisma/seed.ts']);
start('server', ['--import', 'tsx', 'src/index.ts']);
for (let i = 0; ; i++) {
  try { if ((await fetch('http://localhost:3100/api/health')).ok) break; } catch { /* not up yet */ }
  if (i > 60) { console.error('the API did not start'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}
// The web app last: browser checks wait for it, and by then the API is up. The preview sends the production
// Content-Security-Policy (web/vite.config.ts), so a blocked resource shows up here, not only on the live site.
step('web', 'npm', ['run', 'build']);
start('web', [join(dirname(createRequire(resolve('web/package.json')).resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--port', '5173', '--strictPort']);
