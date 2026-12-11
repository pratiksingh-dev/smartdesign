import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { one, pool } from './db.ts';

export const SHOT_DIR = fileURLToPath(new URL('../data/screenshots/', import.meta.url));
const queue: string[] = [];
let running = false;
let browser: Browser | null = null;

/** Capture a screen in the background. Safe to call many times. */
export function enqueueScreenshot(screenId: string) {
  if (process.env.DISABLE_SCREENSHOTS === '1' || queue.includes(screenId)) return;
  queue.push(screenId);
  void run();
}

async function run() {
  if (running) return;
  running = true;
  try {
    await mkdir(SHOT_DIR, { recursive: true });
    while (queue.length) {
      const id = queue.shift()!;
      try { await capture(id); } catch (e) { console.warn('[screenshot] failed', id, (e as Error).message); }
    }
  } finally {
    running = false;
    await browser?.close().catch(() => {});
    browser = null;
  }
}

const DEVICES = {
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
} as const;

async function capture(screenId: string) {
  const s = await one<{ sample_origin: string | null; sample_url: string | null }>('SELECT sample_origin, sample_url FROM screens WHERE id = $1', [screenId]);
  if (!s?.sample_origin || !s.sample_url) return;
  const url = new URL(s.sample_url, s.sample_origin).toString();
  const { chromium } = await import('playwright');
  browser ??= await chromium.launch();
  const meta: Record<string, { w: number; h: number }> = {};
  for (const [name, opts] of Object.entries(DEVICES)) {
    const ctx = await browser.newContext(opts);
    // Never let our own capture visit show up as a user session.
    await ctx.route('**/api/v1/ingest', (r) => r.abort());
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'networkidle', timeout: 20_000 });
    await page.waitForTimeout(300);
    const file = `${screenId}-${name}.png`;
    await page.screenshot({ path: SHOT_DIR + file, fullPage: true });
    const size = await page.evaluate(() => ({ w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight }));
    meta[name] = size;
    await ctx.close();
  }
  await pool.query(
    `UPDATE screens SET screenshot_mobile = $2, screenshot_desktop = $3, screenshot_meta = $4, screenshot_at = now() WHERE id = $1`,
    [screenId, `${screenId}-mobile.png`, `${screenId}-desktop.png`, meta],
  );
  console.log('[screenshot] captured', url);
}
