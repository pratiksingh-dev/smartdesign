/**
 * One command to run everything locally:   npm start
 *  - builds the SDK
 *  - starts the API (with its built-in database), the demo shop and the dashboard
 *  - downloads the screenshot browser the first time, if it is missing
 *  - loads demo data the first time, so the dashboard isn't empty
 *  - opens the dashboard in your browser
 * Press Ctrl+C to stop. Data is kept in apps/api/data/ between runs.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { generateDemoData } from './demo-data.ts';
import { seedResearch } from './seed-research.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const API = process.env.PUBLIC_API_URL ?? 'http://localhost:8787';
const DASHBOARD = 'http://localhost:5173';
const SHOP = 'http://localhost:4000';
const win = process.platform === 'win32';
const children: ChildProcess[] = [];

const say = (msg: string) => console.log(`\x1b[1m[start]\x1b[0m ${msg}`);

const major = Number(process.versions.node.split('.')[0]);
if (major < 18) { console.error(`Node ${process.versions.node} is too old. Install Node 20 or newer from https://nodejs.org`); process.exit(1); }

function run(name: string, color: number, cmd: string, args: string[], cwd = root, env: Record<string, string> = {}) {
  // Own process group (not on Windows), so stopping also ends anything the command started.
  const child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, shell: win, detached: !win });
  const tag = `\x1b[${color}m[${name}]\x1b[0m `;
  const pipe = (s: NodeJS.ReadableStream, out: NodeJS.WriteStream) => {
    let buf = '';
    s.on('data', (d) => { buf += d; const lines = buf.split('\n'); buf = lines.pop()!; for (const l of lines) if (l.trim()) out.write(tag + l + '\n'); });
  };
  pipe(child.stdout!, process.stdout); pipe(child.stderr!, process.stderr);
  child.on('exit', (code) => { if (code && !stopping) say(`${name} stopped (exit code ${code}). See the lines above for the reason.`); });
  children.push(child);
  return child;
}

let stopping = false;
const stop = () => {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (!c.pid) continue;
    try {
      if (win) spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else process.kill(-c.pid, 'SIGTERM');
    } catch { /* already gone */ }
  }
  setTimeout(() => process.exit(0), 500);
};
process.on('SIGINT', stop); process.on('SIGTERM', stop);

async function waitFor(url: string, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) {
    try { if ((await fetch(url)).ok) return true; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// 1. SDK
say('building the SDK…');
const b = spawnSync('npm', ['run', 'build:sdk', '--silent'], { cwd: root, stdio: 'inherit', shell: win });
if (b.status !== 0) { say('SDK build failed. Did you run "npm install" first?'); process.exit(1); }

// 2. Servers
if (await waitFor(`${API}/health`, 0.5)) { say(`something is already running on ${API}. Stop it (Ctrl+C in its terminal) and try again.`); process.exit(1); }
const tsxCli = fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url));
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
run('api', 36, process.execPath, [tsxCli, 'apps/api/src/server.ts'], root, { LOG_LEVEL: 'warn' });
run('shop', 35, process.execPath, ['apps/demo-shop/server.mjs']);
run('dashboard', 32, process.execPath, [viteCli, '--strictPort'], fileURLToPath(new URL('../apps/dashboard', import.meta.url)));

say('starting the API and its built-in database (first start takes ~20 seconds)…');
if (!(await waitFor(`${API}/health`, 90))) { say('the API did not start. Look for [api] errors above.'); stop(); }

// 3. Screenshot browser
let browserReady = true;
try {
  const { chromium } = await import('playwright');
  if (!existsSync(chromium.executablePath())) {
    browserReady = false;
    say('downloading the browser used for screenshots (one time, ~150 MB)…');
    const inst = spawnSync('npx', ['playwright', 'install', 'chromium'], { cwd: root, stdio: 'inherit', shell: win });
    browserReady = inst.status === 0;
    if (!browserReady) say('could not download it. Everything works except screenshots; try "npx playwright install chromium" later.');
  }
} catch { browserReady = false; }

// 4. Demo data on first run
try {
  const projects = (await (await fetch(`${API}/api/v1/projects`)).json()) as { id: string; public_key: string; sessions: number }[];
  const demo = projects.find((p) => p.public_key === 'pk_demo_shop');
  if (demo && demo.sessions === 0) {
    await waitFor(SHOP, 15);
    say('first run: loading 200 demo shopper sessions…');
    const n = await generateDemoData({ api: API, sessions: 200 });
    say(`loaded ${n} sessions`);
    await seedResearch(API, say);
  }
  if (demo && browserReady) {
    // Take any screenshots that are still missing (e.g. after the browser was just downloaded).
    const screens = (await (await fetch(`${API}/api/v1/projects/${demo.id}/screens`)).json()) as { id: string; screenshot_mobile: string | null }[];
    for (const s of screens) if (!s.screenshot_mobile) await fetch(`${API}/api/v1/screens/${s.id}/capture`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  }
} catch (e) { say(`could not load demo data: ${(e as Error).message}`); }

await waitFor(DASHBOARD, 30);
console.log(`
  \x1b[1m✔ Running.\x1b[0m

    Dashboard   ${DASHBOARD}
    Demo shop   ${SHOP}   (click around: your visits appear in the dashboard)
    API         ${API}

  Screenshots of each screen appear within a minute. Press Ctrl+C to stop.
`);
if (!process.env.NO_OPEN) {
  const opener = process.platform === 'darwin' ? 'open' : win ? 'start' : 'xdg-open';
  spawn(opener, [DASHBOARD], { shell: win, stdio: 'ignore', detached: true }).on('error', () => {});
}
