/**
 * Import a "Persona Based App Journeys" hub (the zip or its folder) into SmartDesign.
 *
 *   npm run import:journeys -- --source ~/Downloads/Persona_Based_App_Journeys.zip --email you@company.com
 *
 * Options: --url (default http://localhost:8787), --product "Name" (created if missing; default: the
 * first product), --password (or SD_PASSWORD, or you are asked), --replace (re-import flows that exist).
 *
 * Each journey becomes a flow:
 *  - the journey with its default settings gives the steps, one per screen, in order;
 *  - every other setting (persona, user type, KYC route, …) that shows other screens becomes a
 *    path, and screens only that path shows become extra steps on it;
 *  - the "Path: with errors" setting does not make a path: its extra screens (invalid OTP, PAN
 *    mismatch…) are added as states of the step they follow.
 * The hub is read in a headless browser, so its own journey definitions are used as they are.
 * Nothing is sent anywhere except to the SmartDesign server you name.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

interface Control { key: string; label: string; options: { id: string; t: string }[] }
interface Variant { key: string; label: string; optId: string; optT: string; seq: string[] }
interface Journey { id: string; title: string; tag: string; desc: string; controls: Control[]; defaults: Record<string, string>; titles: Record<string, string>; main: string[]; variants: Variant[]; src: Record<string, string> }

const say = (m: string) => console.log(`\x1b[1m[import]\x1b[0m ${m}`);
const fail = (m: string): never => { console.error(`\x1b[31m[import]\x1b[0m ${m}`); process.exit(1); };

function args() {
  const a = process.argv.slice(2), out: Record<string, string | boolean> = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2), v = a[i + 1];
    if (v === undefined || v.startsWith('--')) out[k] = true; else { out[k] = v; i++; }
  }
  return out;
}

/* ---------- 1. read the hub ---------- */

function unpack(source: string) {
  if (!existsSync(source)) fail(`Not found: ${source}`);
  if (statSync(source).isDirectory()) return { dir: source, cleanup: () => {} };
  const dir = mkdtempSync(join(tmpdir(), 'sd-journeys-'));
  const r = spawnSync('unzip', ['-q', '-o', source, '-d', dir], { stdio: 'inherit' });
  if (r.status !== 0) fail('Could not unzip the file. Unzip it yourself and pass the folder to --source.');
  // the zip may contain one top folder
  const root = existsSync(join(dir, 'index.html')) ? dir : spawnSync('find', [dir, '-name', 'index.html', '-maxdepth', '3'], { encoding: 'utf8' }).stdout.split('\n')[0].replace(/\/index\.html$/, '');
  if (!root || !existsSync(join(root, 'index.html'))) fail('No index.html in the zip: is this the journeys hub?');
  return { dir: root, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

async function readHub(dir: string): Promise<Journey[]> {
  const { chromium } = await import('playwright');
  let browser;
  try { browser = await chromium.launch(); }
  catch {
    say('downloading the headless browser used to read the hub (one time, ~150 MB)…');
    spawnSync('npx', ['playwright', 'install', 'chromium'], { stdio: 'inherit', shell: process.platform === 'win32' });
    browser = await chromium.launch();
  }
  const page = await browser.newPage();
  // the hub only needs its own files; block the network
  await page.route(/^https?:/, (r) => r.abort());
  await page.goto(pathToFileURL(join(dir, 'index.html')).href);
  await page.waitForFunction('!!window.__hub', null, { timeout: 15000 }).catch(() => fail('This page has no journeys (window.__hub missing).'));
  // plain JavaScript text: functions compiled by tsx would carry helpers the page does not have
  const journeys = (await page.evaluate(`(() => {
    const H = window.__hub;
    return H.journeys().map((j) => {
      const seqOf = (st) => { try { return j.sequence(Object.assign({}, st)); } catch (e) { return null; } };
      const main = seqOf(j.defaults) || [];
      const variants = [];
      for (const c of j.controls) for (const o of c.options) {
        if (j.defaults[c.key] === o.id) continue;
        const seq = seqOf(Object.assign({}, j.defaults, { [c.key]: o.id }));
        if (seq) variants.push({ key: c.key, label: c.label, optId: o.id, optT: o.t, seq });
      }
      // a setting that changes nothing on its own (e.g. KYC route, shown only once the loan offer is
      // unlocked) is tried together with each other setting that does change the journey
      const key = (q) => q.join();
      for (const c of j.controls) {
        const own = variants.filter((v) => v.key === c.key);
        if (own.some((v) => key(v.seq) !== key(main))) continue;
        // the first setting that brings it to life is enough; more would repeat the same screens
        for (const other of variants.filter((v) => v.key !== c.key && key(v.seq) !== key(main))) {
          const found = [];
          for (const o of c.options) {
            const seq = seqOf(Object.assign({}, j.defaults, { [other.key]: other.optId, [c.key]: o.id }));
            if (seq && key(seq) !== key(other.seq)) found.push({ key: c.key, label: c.label, optId: o.id, optT: o.t + ' (with ' + other.optT + ')', seq });
          }
          if (found.length) { variants.push(...found); break; }
        }
      }
      const ids = new Set(main.concat(...variants.map((v) => v.seq)));
      const src = {};
      for (const id of ids) { try { src[id] = j.src(id); } catch (e) {} }
      return { id: j.id, title: j.title, tag: j.tag, desc: j.desc, defaults: j.defaults, titles: j.titles,
        controls: j.controls.map((c) => ({ key: c.key, label: c.label, options: c.options.map((o) => ({ id: o.id, t: o.t })) })), main, variants, src };
    });
  })()`)) as Journey[];
  await browser.close();
  return journeys;
}

/* ---------- 2. journey → steps, states and paths ---------- */

export interface Model {
  order: string[];                       // step keys (a step key is the screen id of its main screen)
  states: Map<string, string[]>;         // step key → extra screens
  paths: { name: string; description: string; steps: string[]; isDefault: boolean }[];
}

const isErrorSwitch = (v: Variant) => v.key === 'path' || /^path$/i.test(v.label);

export function buildModel(j: Journey): Model {
  const order = [...new Set(j.main)];
  const stepOf = new Map(order.map((s) => [s, s]));
  const states = new Map<string, string[]>();
  const paths: Model['paths'] = [];
  const seen = new Set([j.main.join()]);
  // error switches first, so their screens become states rather than steps of other paths
  const variants = [...j.variants].sort((a, b) => Number(isErrorSwitch(b)) - Number(isErrorSwitch(a)));
  for (const v of variants) {
    const key = v.seq.join();
    if (seen.has(key)) continue;
    seen.add(key);
    if (isErrorSwitch(v)) {
      let last: string | null = null;
      for (const sid of v.seq) {
        if (stepOf.has(sid)) { last = stepOf.get(sid)!; continue; }
        const owner = last ?? order[0];
        states.set(owner, [...(states.get(owner) ?? []), sid]);
        stepOf.set(sid, owner);
      }
      continue;
    }
    let prev: string | null = null;
    for (const sid of v.seq) {
      if (!stepOf.has(sid)) {
        const at = prev ? order.indexOf(prev) + 1 : 0;
        order.splice(at, 0, sid);
        stepOf.set(sid, sid);
      }
      prev = stepOf.get(sid)!;
    }
    const steps = [...new Set(v.seq.map((sid) => stepOf.get(sid)!))];
    paths.push({ name: `${v.label}: ${v.optT}`, description: `From the journeys hub: ${v.label} = ${v.optT}, other settings as default.`, steps, isDefault: false });
  }
  if (paths.length) {
    const defaults = j.controls.filter((c) => !(c.key === 'path' || /^path$/i.test(c.label)))
      .map((c) => c.options.find((o) => o.id === j.defaults[c.key])?.t).filter(Boolean).join(' · ');
    paths.unshift({ name: `Default${defaults ? `: ${defaults}` : ''}`, description: 'The journey with the hub’s default settings.', steps: [...new Set(j.main.map((s) => stepOf.get(s)!))], isDefault: true });
  }
  return { order, states, paths };
}

/* ---------- 3. send to SmartDesign ---------- */

class Api {
  cookie = '';
  constructor(private base: string) {}
  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(this.base + path, { method, headers: { cookie: this.cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.getSetCookie?.() ?? [];
    for (const c of set) if (c.startsWith('sd_session=')) this.cookie = c.split(';')[0];
    if (r.status === 204) return undefined as T;
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${method} ${path}: ${(data as { error?: string }).error ?? r.status}`);
    return data as T;
  }
}

const MIME: Record<string, string> = { '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' };
function dataUrl(dir: string, rel: string | undefined) {
  if (!rel) return null;
  const f = resolve(dir, rel);
  if (!f.startsWith(resolve(dir)) || !existsSync(f) || !MIME[extname(f).toLowerCase()]) return null;
  return `data:${MIME[extname(f).toLowerCase()]};base64,${readFileSync(f).toString('base64')}`;
}

async function main() {
  const a = args();
  if (!a.source || !a.email) fail('Usage: npm run import:journeys -- --source <zip or folder> --email <your login> [--url http://localhost:8787] [--product "Name"] [--replace]');
  const base = String(a.url ?? 'http://localhost:8787').replace(/\/$/, '');
  let password = String(a.password ?? process.env.SD_PASSWORD ?? '');
  if (!password) { const rl = createInterface({ input: process.stdin, output: process.stdout }); password = await rl.question('SmartDesign password: '); rl.close(); }

  const api = new Api(base);
  try { await api.call('POST', '/api/v2/login', { email: a.email, password }); }
  catch (e) { fail(`Could not log in to ${base}: ${(e as Error).message}. Is SmartDesign running?`); }
  const me = await api.call<{ products: { id: string; name: string; role: string }[] }>('GET', '/api/v2/me');
  let product = typeof a.product === 'string' ? me.products.find((p) => p.name.toLowerCase() === String(a.product).toLowerCase()) : me.products[0];
  if (!product) {
    if (typeof a.product !== 'string') fail('You have no product yet. Pass --product "Name" to create one.');
    const p = await api.call<{ id: string; name: string }>('POST', '/api/v2/products', { name: a.product, platforms: ['android', 'ios', 'web'] });
    product = { ...p, role: 'admin' };
    say(`created the product ${p.name}`);
  }
  if (product.role === 'viewer') fail(`You are a viewer of ${product.name}; you need the editor role to import.`);

  const { dir, cleanup } = unpack(resolve(String(a.source)));
  try {
    say('reading the journeys…');
    const journeys = await readHub(dir);
    say(`found ${journeys.length} journeys: ${journeys.map((j) => j.title).join(', ')}`);
    const existing = await api.call<{ id: string; name: string }[]>('GET', `/api/v2/products/${product.id}/flows`);

    for (const j of journeys) {
      const old = existing.find((f) => f.name === j.title);
      if (old && !a.replace) { say(`skipped ${j.title}: a flow with this name exists (use --replace to import it again)`); continue; }
      if (old) await api.call('DELETE', `/api/v2/flows/${old.id}`);
      const m = buildModel(j);
      const platform = Object.values(j.src).every((s) => /(^|\/)web\//.test(s)) ? 'web' : 'android';
      const title = (sid: string) => j.titles[sid] ?? sid;

      const flow = await api.call<{ id: string }>('POST', `/api/v2/products/${product.id}/flows`, { name: j.title, area: j.tag || 'General', description: j.desc });
      const steps = await api.call<{ id: string; name: string }[]>('PUT', `/api/v2/flows/${flow.id}/steps`, { steps: m.order.map((sid) => ({ name: title(sid).slice(0, 120) })) });
      const idOf = new Map(m.order.map((sid, i) => [sid, steps[i].id]));

      let images = 0;
      for (const sid of m.order) {
        const img = dataUrl(dir, j.src[sid]);
        if (img) { await api.call('PUT', `/api/v2/steps/${idOf.get(sid)}/screens/${platform}`, { image: img, title: title(sid) }); images++; }
        for (const st of m.states.get(sid) ?? []) {
          const simg = dataUrl(dir, j.src[st]);
          if (simg) { await api.call('POST', `/api/v2/steps/${idOf.get(sid)}/screens`, { platform, image: simg, title: title(st).slice(0, 160) }); images++; }
        }
      }
      for (const p of m.paths) {
        await api.call('POST', `/api/v2/flows/${flow.id}/paths`, { name: p.name.slice(0, 120), description: p.description, step_ids: p.steps.map((s) => idOf.get(s)), is_default: p.isDefault });
      }
      const nStates = [...m.states.values()].reduce((n, x) => n + x.length, 0);
      say(`✔ ${j.title}: ${m.order.length} steps, ${nStates} extra screen states, ${m.paths.length} paths, ${images} images (${platform})`);
    }
    say(`done. Open SmartDesign → ${product.name} → Flows. Funnel numbers come next: Add numbers → Tableau view or CSV.`);
  } finally { cleanup(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((e) => fail((e as Error).message));
