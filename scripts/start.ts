/**
 * One command to run SmartDesign locally:   npm start
 *  - starts the API (with its built-in database) and the dashboard
 *  - opens the dashboard; the first visit asks you to create the owner account
 * Press Ctrl+C to stop. Data is kept in apps/api/data/ between runs.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const DASHBOARD = 'http://localhost:5173';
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

say('starting SmartDesign (the first start takes about 20 seconds)…');
const API_URL = `http://localhost:${process.env.API_PORT ?? 8787}`;
if (await waitFor(`${API_URL}/health`, 0.5)) { say(`something is already running on ${API_URL}. Stop it (Ctrl+C in its terminal) and try again.`); process.exit(1); }
const tsxCli = fileURLToPath(new URL('../node_modules/tsx/dist/cli.mjs', import.meta.url));
const viteCli = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
run('api', 36, process.execPath, [tsxCli, 'apps/api/src/server.ts'], root, { LOG_LEVEL: 'warn' });
run('dashboard', 32, process.execPath, [viteCli, '--strictPort'], fileURLToPath(new URL('../apps/dashboard', import.meta.url)), { API_URL });
if (!(await waitFor(`${API_URL}/health`, 90))) { say('the API did not start. Look for [api] errors above.'); stop(); }
await waitFor(DASHBOARD, 30);
console.log(`
  \x1b[1m✔ SmartDesign is running:\x1b[0m  ${DASHBOARD}

  First time? The page asks you to create the owner account (tick “demo product” to get sample data).
  Teammates on your network can open http://<this computer's IP>:5173 once you invite them.
  Press Ctrl+C to stop.
`);
if (!process.env.NO_OPEN) {
  const opener = process.platform === 'darwin' ? 'open' : win ? 'start' : 'xdg-open';
  spawn(opener, [DASHBOARD], { shell: win, stdio: 'ignore', detached: true }).on('error', () => {});
}
