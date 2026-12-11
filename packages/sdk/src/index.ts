import { SCHEMA_VERSION, type Device, type ElementInfo, type IngestBatch, type JourneyEvent } from '@jm/event-schema';

const SDK_VERSION = '0.1.0';

interface Config {
  projectKey: string;
  endpoint: string;          // e.g. https://api.yourproduct.com
  flushIntervalMs?: number;
  maxBatch?: number;
  debug?: boolean;
}

const uuid = (): string =>
  (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() ??
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

const device = (): Device => (innerWidth < 768 ? 'mobile' : innerWidth < 1024 ? 'tablet' : 'desktop');
const docSize = () => ({
  w: Math.max(document.documentElement.scrollWidth, innerWidth),
  h: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0, innerHeight),
});

/** Short, stable CSS path. Stops at an id; at most 4 levels. */
function selectorOf(el: Element): string {
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== document.body && parts.length < 4) {
    let p = cur.tagName.toLowerCase();
    if (cur.id) { parts.unshift(`${p}#${cur.id}`); break; }
    const cls = [...cur.classList].filter((c) => !/\d{3,}|^css-|^sc-/.test(c)).slice(0, 2);
    if (cls.length) p += '.' + cls.join('.');
    parts.unshift(p);
    cur = cur.parentElement;
  }
  return parts.join(' > ');
}

/** Privacy: only labels of buttons and links, never input values or masked areas. */
function elementInfo(target: Element): ElementInfo {
  const el = (target.closest('button,a,summary,[role=button],input,select,textarea,label') as Element) ?? target;
  const masked = !!el.closest('[data-jm-mask]');
  const tag = el.tagName.toLowerCase();
  let text: string | undefined;
  if (!masked && (tag === 'button' || tag === 'a' || tag === 'summary' || el.getAttribute('role') === 'button')) {
    text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || el.getAttribute('aria-label') || undefined;
  }
  if (!masked && tag === 'input' && ['submit', 'button'].includes((el as HTMLInputElement).type)) {
    text = (el as HTMLInputElement).value.slice(0, 60);
  }
  return { tag, selector: selectorOf(el), text };
}

class Tracker {
  private cfg!: Required<Config>;
  private queue: JourneyEvent[] = [];
  private seq = 0;
  private sessionId = '';
  private screen: { key?: string; started: number; maxScroll: number } | null = null;
  private clicks: { x: number; y: number; t: number }[] = [];
  private lastUrl = '';
  private started = false;

  init(config: Config) {
    if (this.started) return;
    if (!config?.projectKey || !config?.endpoint) { console.warn('[JourneyMapper] projectKey and endpoint are required'); return; }
    this.started = true;
    this.cfg = { flushIntervalMs: 5000, maxBatch: 50, debug: false, ...config, endpoint: config.endpoint.replace(/\/$/, '') };
    this.sessionId = this.restoreSession();

    addEventListener('click', (e) => this.onClick(e), { capture: true, passive: true });
    addEventListener('scroll', () => this.onScroll(), { passive: true });
    addEventListener('error', (e) => this.push({ type: 'error', name: String(e.message).slice(0, 200) }));
    addEventListener('pagehide', () => { this.leaveScreen(); this.flush(true); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(true); });

    // Single-page apps: watch history changes.
    for (const m of ['pushState', 'replaceState'] as const) {
      const orig = history[m];
      history[m] = function (this: History, ...args: Parameters<History['pushState']>) {
        const r = orig.apply(this, args);
        dispatchEvent(new Event('jm:locationchange'));
        return r;
      };
    }
    addEventListener('popstate', () => dispatchEvent(new Event('jm:locationchange')));
    addEventListener('jm:locationchange', () => { if (location.pathname + location.search !== this.lastUrl) this.enterScreen(); });

    setInterval(() => this.flush(), this.cfg.flushIntervalMs);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => this.enterScreen());
    else this.enterScreen();
  }

  /** Name the current screen explicitly. Overrides URL-based detection. */
  screenName(key: string) {
    if (!this.started) return;
    this.enterScreen(key);
  }

  track(name: string, props?: JourneyEvent['props']) {
    if (!this.started) return;
    this.push({ type: 'custom', name, props });
  }

  // ---------------------------------------------------------------
  private restoreSession(): string {
    const KEY = 'jm_session';
    const IDLE = 30 * 60 * 1000;
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw) as { id: string; last: number; seq: number };
        if (Date.now() - s.last < IDLE) { this.seq = s.seq; return s.id; }
      }
    } catch { /* storage blocked */ }
    return uuid();
  }

  private saveSession() {
    try { sessionStorage.setItem('jm_session', JSON.stringify({ id: this.sessionId, last: Date.now(), seq: this.seq })); } catch { /* ignore */ }
  }

  private enterScreen(key?: string) {
    this.leaveScreen();
    this.lastUrl = location.pathname + location.search;
    this.screen = { key, started: Date.now(), maxScroll: 0 };
    this.onScroll();
    this.push({ type: 'screen_view', screen_key: key, title: document.title.slice(0, 120) });
  }

  private leaveScreen() {
    if (!this.screen) return;
    this.push({
      type: 'screen_leave',
      screen_key: this.screen.key,
      duration_ms: Date.now() - this.screen.started,
      max_scroll: Math.round(this.screen.maxScroll * 1000) / 1000,
    });
    this.screen = null;
  }

  private onScroll() {
    if (!this.screen) return;
    const seen = (scrollY + innerHeight) / docSize().h;
    if (seen > this.screen.maxScroll) this.screen.maxScroll = Math.min(1, seen);
  }

  private onClick(e: MouseEvent) {
    const target = e.target as Element | null;
    if (!target || !(target instanceof Element)) return;
    const d = docSize();
    const x = e.pageX / d.w, y = e.pageY / d.h;
    const element = elementInfo(target);
    this.push({ type: 'click', x: round(x), y: round(y), element, screen_key: this.screen?.key });

    // Rage click: 3+ clicks within 700 ms and 30 px.
    const now = Date.now();
    this.clicks = this.clicks.filter((c) => now - c.t < 700 && Math.hypot(c.x - e.pageX, c.y - e.pageY) < 30);
    this.clicks.push({ x: e.pageX, y: e.pageY, t: now });
    if (this.clicks.length === 3) {
      this.push({ type: 'rage_click', x: round(x), y: round(y), element, count: 3, screen_key: this.screen?.key });
    }
  }

  private push(partial: Partial<JourneyEvent> & { type: JourneyEvent['type'] }) {
    const ev: JourneyEvent = {
      event_id: uuid(),
      session_id: this.sessionId,
      seq: ++this.seq,
      ts: new Date().toISOString(),
      url: (location.pathname + location.search).slice(0, 500),
      device: device(),
      viewport: { w: innerWidth, h: innerHeight },
      doc: docSize(),
      screen_key: this.screen?.key,
      ...partial,
    };
    this.queue.push(ev);
    this.saveSession();
    if (this.cfg.debug) console.debug('[JourneyMapper]', ev.type, ev);
    if (this.queue.length >= this.cfg.maxBatch) this.flush();
  }

  private flush(unloading = false) {
    if (!this.queue.length) return;
    const events = this.queue.splice(0, this.cfg.maxBatch);
    const batch: IngestBatch = { project_key: this.cfg.projectKey, schema_version: SCHEMA_VERSION, sdk_version: SDK_VERSION, events };
    const body = JSON.stringify(batch);
    const url = `${this.cfg.endpoint}/api/v1/ingest`;
    // text/plain avoids a CORS preflight and works with sendBeacon.
    if (unloading && navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))) return;
    fetch(url, { method: 'POST', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true }).catch(() => {
      // Put them back once; drop if the queue is already large so memory stays bounded.
      if (this.queue.length < 500) this.queue.unshift(...events);
    });
    if (this.queue.length) this.flush(unloading);
  }
}

const round = (n: number) => Math.round(n * 10000) / 10000;

const tracker = new Tracker();
export const init = (c: Config) => tracker.init(c);
export const screen = (key: string) => tracker.screenName(key);
export const track = (name: string, props?: JourneyEvent['props']) => tracker.track(name, props);

// Script-tag install: <script src=".../jm.js" data-project-key="..." data-endpoint="..."></script>
const tag = document.currentScript as HTMLScriptElement | null;
if (tag?.dataset.projectKey) {
  init({ projectKey: tag.dataset.projectKey, endpoint: tag.dataset.endpoint || new URL(tag.src).origin, debug: tag.dataset.debug === 'true' });
}
(window as unknown as { JourneyMapper: unknown }).JourneyMapper = { init, screen, track };
