/**
 * Demo data without a browser: builds realistic shopper sessions for the demo shop and sends
 * them to the ingestion API in exactly the format the SDK uses. Clicks land on the real
 * button positions (scripts/demo-layout.json), so heatmaps line up with the screenshots.
 *   npx tsx scripts/demo-data.ts 200
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { JourneyEvent, IngestBatch } from '@jm/event-schema';

interface El { x: number; y: number; w: number; h: number; tag: string; selector: string; text?: string }
interface PageLayout { title: string; doc: { w: number; h: number }; viewport: { w: number; h: number }; els: Record<string, El> }
type Device = 'mobile' | 'desktop';
const layout = JSON.parse(readFileSync(fileURLToPath(new URL('./demo-layout.json', import.meta.url)), 'utf8')) as Record<Device, Record<string, PageLayout>>;

const rnd = Math.random;
const chance = (p: number) => rnd() < p;
const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];

class SessionBuilder {
  events: JourneyEvent[] = [];
  private seq = 0;
  private id = randomUUID();
  private t: number;
  private page: { url: string; l: PageLayout; start: number; maxScroll: number } | null = null;
  constructor(private device: Device, start: number) { this.t = start; }

  private push(partial: Partial<JourneyEvent> & { type: JourneyEvent['type'] }) {
    const l = this.page!.l;
    this.events.push({ event_id: randomUUID(), session_id: this.id, seq: ++this.seq, ts: new Date(this.t).toISOString(),
      url: this.page!.url, device: this.device, viewport: l.viewport, doc: l.doc, ...partial });
  }
  wait(minS: number, maxS: number) { this.t += (minS + rnd() * (maxS - minS)) * 1000; return this; }

  open(url: string, layoutKey = url.split('?')[0]) {
    this.leave();
    const l = layout[this.device][layoutKey];
    if (!l) throw new Error(`no layout for ${layoutKey}`);
    this.page = { url, l, start: this.t, maxScroll: Math.min(1, l.viewport.h / l.doc.h) };
    this.push({ type: 'screen_view', title: l.title });
    return this.wait(0.5, 2);
  }
  /** Scroll so that the given fraction of the page height has been seen. */
  seen(frac: number) { if (this.page) this.page.maxScroll = Math.max(this.page.maxScroll, Math.min(1, frac)); return this; }
  click(sel: string, times = 1) {
    const el = this.page!.l.els[sel];
    if (!el) throw new Error(`no element ${sel} on ${this.page!.url}`);
    this.seen(el.y + el.h);
    const x = el.x + (rnd() - 0.5) * el.w * 0.7, y = el.y + (rnd() - 0.5) * el.h * 0.6;
    const element = { tag: el.tag, selector: el.selector, text: el.text };
    for (let i = 1; i <= times; i++) {
      this.push({ type: 'click', x: round(x), y: round(y), element });
      if (i === 3) this.push({ type: 'rage_click', x: round(x), y: round(y), element, count: 3 });
      this.t += times > 1 ? 150 + rnd() * 150 : 0;
    }
    return this.wait(0.3, 1.5);
  }
  leave() {
    if (!this.page) return;
    this.push({ type: 'screen_leave', duration_ms: Math.round(this.t - this.page.start), max_scroll: round(this.page.maxScroll) });
    this.page = null;
  }
  done() { this.leave(); return this.events; }
}
const round = (n: number) => Math.round(n * 10000) / 10000;

/** One shopper. Mirrors scripts/simulate.ts, including the problems on the Payment page. */
function buildSession(start: number): JourneyEvent[] {
  const device: Device = chance(0.6) ? 'mobile' : 'desktop';
  const mobile = device === 'mobile';
  const s = new SessionBuilder(device, start);
  s.open('/').wait(2, 8);
  if (chance(0.15)) return s.done();

  let productId = pick([8812, 8813, 8814, 8815]);
  if (chance(0.65)) {
    const empty = chance(0.12);
    s.click('input[name=q]').wait(1, 4).click('form button');
    s.open(`/search?q=${empty ? 'xyzzy' : 'shoes'}`, empty ? '/search?q=xyzzy' : '/search?q=shoes').wait(2, 10);
    if (empty) {
      if (chance(0.5)) return s.done();
      s.click('.empty-state a').open('/').wait(1, 4);
      s.click('a.btn.secondary[href^="/product/"]');
    } else s.click('a.btn.secondary[href^="/product/"]');
  } else s.click('a.btn.secondary[href^="/product/"]');

  s.open(`/product/${productId}`, '/product/8812').seen(0.8).wait(5, 25);
  if (chance(0.3)) return s.done();
  s.click('#size').wait(1, 3).click('#add');
  s.open(`/cart?add=${productId}`, '/cart').wait(2, 8);
  if (chance(0.12)) return s.done();
  s.click('a[href="/checkout/address"]');
  s.open('/checkout/address').click('#n').wait(8, 30).click('#a').wait(5, 20);
  if (chance(0.15)) return s.done();
  s.click('a[href="/checkout/payment"]');

  // --- Payment ---
  s.open('/checkout/payment').wait(3, 10);
  if (chance(0.35)) {
    s.click('#coupon').wait(2, 6);
    s.click('#apply', chance(0.6) ? 4 : 1).wait(2, 8); // the button does nothing, so people press again
    if (chance(0.35)) return s.done();
  }
  if (mobile && chance(0.45)) { s.seen(0.55).wait(10, 40); return s.done(); } // never found Pay
  if (chance(0.15)) s.click('#other').wait(2, 6);
  if (!mobile && chance(0.12)) return s.done();
  s.click('#cn').wait(15, 40).click('#pay');
  s.open('/order/confirmed').wait(3, 10);
  if (chance(0.2)) s.click('a.btn.secondary');
  return s.done();
}

export async function generateDemoData({ api, sessions, projectKey = 'pk_demo_shop', origin = 'http://localhost:4000', days = 14 }:
  { api: string; sessions: number; projectKey?: string; origin?: string; days?: number }) {
  let sent = 0;
  const now = Date.now();
  const starts = Array.from({ length: sessions }, () => now - rnd() * days * 864e5 - 30 * 60e3).sort();
  const queue = [...starts];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const events = buildSession(queue.shift()!);
      for (let i = 0; i < events.length; i += 200) {
        const batch: IngestBatch = { project_key: projectKey, schema_version: 1, sdk_version: 'demo', events: events.slice(i, i + 200) };
        const r = await fetch(`${api}/api/v1/ingest`, { method: 'POST', headers: { 'content-type': 'text/plain', origin }, body: JSON.stringify(batch) });
        if (!r.ok) throw new Error(`ingest failed: ${r.status} ${await r.text()}`);
      }
      sent++;
    }
  }));
  return sent;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const api = process.env.PUBLIC_API_URL ?? 'http://localhost:8787';
  const n = Number(process.argv[2] ?? 200);
  generateDemoData({ api, sessions: n }).then((c) => console.log(`sent ${c} demo sessions to ${api}`)).catch((e) => { console.error(e.message); process.exit(1); });
}
