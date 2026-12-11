/**
 * Developer tool: measures where the demo shop's buttons are, on a phone and a laptop,
 * and saves it to scripts/demo-layout.json. The demo-data generator uses that file to
 * place clicks exactly where the real buttons are. Re-run after changing the demo shop:
 *   npx tsx scripts/measure-demo.ts
 */
import { writeFile } from 'node:fs/promises';
import { chromium, devices } from 'playwright';

const SHOP = process.env.SHOP_URL ?? 'http://localhost:4000';
const pages: Record<string, string[]> = {
  '/': ['input[name=q]', 'form button', 'a.btn.secondary[href^="/product/"]'],
  '/search?q=shoes': ['a.btn.secondary[href^="/product/"]'],
  '/search?q=xyzzy': ['.empty-state a'],
  '/product/8812': ['#size', '#add'],
  '/cart': ['a[href="/checkout/address"]', 'a[href="/"].btn'],
  '/checkout/address': ['#n', '#a', 'a[href="/checkout/payment"]'],
  '/checkout/payment': ['#coupon', '#apply', '#cn', '#other', '#pay'],
  '/order/confirmed': ['a.btn.secondary'],
};

const browser = await chromium.launch();
const out: Record<string, unknown> = {};
for (const [device, opts] of Object.entries({ mobile: devices['iPhone 13'], desktop: { viewport: { width: 1280, height: 800 } } })) {
  const ctx = await browser.newContext(opts);
  await ctx.route('**/api/v1/ingest', (r) => r.abort());
  const page = await ctx.newPage();
  const perPage: Record<string, unknown> = {};
  for (const [path, sels] of Object.entries(pages)) {
    await page.goto(SHOP + path, { waitUntil: 'load' });
    // Sent as a string: tsx would otherwise add helper code the browser doesn't have.
    perPage[path] = await page.evaluate(`((sels) => {
      // Same element description the SDK sends (see packages/sdk/src/index.ts).
      const selectorOf = (el) => {
        const parts = []; let cur = el;
        while (cur && cur !== document.body && parts.length < 4) {
          let p = cur.tagName.toLowerCase();
          if (cur.id) { parts.unshift(\`\${p}#\${cur.id}\`); break; }
          const cls = [...cur.classList].filter((c) => !/\\d{3,}|^css-|^sc-/.test(c)).slice(0, 2);
          if (cls.length) p += '.' + cls.join('.');
          parts.unshift(p); cur = cur.parentElement;
        }
        return parts.join(' > ');
      };
      const doc = { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight };
      const els = {};
      for (const s of sels) {
        const el = document.querySelector(s);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const tag = el.tagName.toLowerCase();
        const text = ['button', 'a', 'summary'].includes(tag) ? (el.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 60) : undefined;
        els[s] = { x: (r.left + scrollX + r.width / 2) / doc.w, y: (r.top + scrollY + r.height / 2) / doc.h, w: r.width / doc.w, h: r.height / doc.h, tag, selector: selectorOf(el), text };
      }
      return { title: document.title, doc, viewport: { w: innerWidth, h: innerHeight }, els };
    })(${JSON.stringify(sels)})`);
  }
  out[device] = perPage;
  await ctx.close();
}
await browser.close();
await writeFile(new URL('./demo-layout.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
console.log('saved scripts/demo-layout.json');
