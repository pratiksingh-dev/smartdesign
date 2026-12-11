/**
 * Drives real browsers through the demo shop so the dashboard has data.
 * Every click is a real click, so the SDK records it exactly as it would for a person.
 *   npm run simulate -- 150      (number of sessions, default 120)
 */
import { chromium, devices, type Browser, type Page } from 'playwright';

const SHOP = process.env.SHOP_URL ?? 'http://localhost:4000';
const TOTAL = Number(process.argv[2] ?? 120);
const PARALLEL = 6;
const rnd = () => Math.random();
const chance = (p: number) => rnd() < p;
const pause = (page: Page, min = 150, max = 700) => page.waitForTimeout(min + rnd() * (max - min));

async function session(browser: Browser, n: number) {
  const mobile = chance(0.6);
  const ctx = await browser.newContext(mobile ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const tap = (sel: string) => (mobile ? page.tap(sel) : page.click(sel));
  try {
    await page.goto(`${SHOP}/`, { waitUntil: 'load' });
    await pause(page);
    if (chance(0.15)) return; // bounced from home

    if (chance(0.65)) {
      await page.fill('input[name=q]', chance(0.12) ? 'xyzzy' : ['shoes', 'runner', 'socks', ''][Math.floor(rnd() * 4)]);
      await tap('form button');
      await page.waitForLoadState('load');
      await pause(page);
      if (await page.locator('.empty-state').count()) {
        if (chance(0.5)) return;
        await tap('.empty-state a'); await page.waitForLoadState('load');
      }
    }
    const view = page.locator('a.btn.secondary[href^="/product/"]');
    if (!(await view.count())) return;
    await view.nth(Math.floor(rnd() * (await view.count()))).click();
    await page.waitForLoadState('load');
    await page.mouse.wheel(0, 300); await pause(page);
    if (chance(0.3)) return;

    await tap('#add'); await page.waitForLoadState('load'); await pause(page);
    if (chance(0.12)) return;
    await page.click('a[href="/checkout/address"]'); await page.waitForLoadState('load');
    await page.fill('#n', 'Test User'); await pause(page, 300, 900);
    if (chance(0.15)) return;
    await page.click('a[href="/checkout/payment"]'); await page.waitForLoadState('load');
    await pause(page, 400, 1200);

    // --- Payment: the screen with the problems ---
    if (chance(0.35)) {
      await page.fill('#coupon', 'SAVE10');
      const box = await page.locator('#apply').boundingBox();
      if (box) {
        // Nothing happens when they press Apply, so many press again and again.
        const presses = chance(0.6) ? 4 : 1;
        for (let i = 0; i < presses; i++) { await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForTimeout(120); }
      }
      if (chance(0.35)) return; // gave up after the coupon failed
    }
    if (mobile && chance(0.45)) { await page.mouse.wheel(0, 120); await pause(page, 800, 2000); return; } // never found Pay
    if (chance(0.15)) { await page.click('#other'); await pause(page); }
    if (!mobile && chance(0.12)) return;
    await page.locator('#pay').scrollIntoViewIfNeeded();
    await pause(page);
    await page.click('#pay'); await page.waitForLoadState('load');
    await pause(page);
  } catch (e) {
    console.warn(`session ${n} stopped early: ${(e as Error).message.split('\n')[0]}`);
  } finally {
    // Leaving the page fires pagehide, which flushes the SDK queue.
    await page.goto('about:blank').catch(() => {});
    await page.waitForTimeout(150);
    await ctx.close();
  }
}

const browser = await chromium.launch();
let next = 0, done = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (next < TOTAL) {
    const n = next++;
    await session(browser, n);
    if (++done % 20 === 0) console.log(`${done}/${TOTAL} sessions`);
  }
}));
await browser.close();
console.log(`Done: ${TOTAL} sessions sent to the API.`);
