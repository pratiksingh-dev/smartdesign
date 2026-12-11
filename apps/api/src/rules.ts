/** Pure functions with no database access, so they are easy to test. */

const PARAM = /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|[A-Za-z0-9_-]{24,})$/i;

/**
 * URL → screen key. Query strings and hashes are dropped; ids become :id.
 *   /product/8812?ref=x  → /product/:id
 *   /Checkout/Payment/   → /checkout/payment
 */
export function screenKeyFromUrl(url: string): string {
  const path = url.split(/[?#]/)[0] || '/';
  const segs = path
    .split('/')
    .filter(Boolean)
    .map((s) => {
      let d = s;
      try { d = decodeURIComponent(s); } catch { /* keep raw */ }
      return PARAM.test(d) ? ':id' : d.toLowerCase();
    });
  return '/' + segs.join('/');
}

/** /checkout/payment → "Checkout › Payment"; /product/:id → "Product detail"; / → "Home". */
export function screenNameFromKey(key: string): string {
  if (!key.startsWith('/')) return titleCase(key.replace(/[_-]+/g, ' '));
  const segs = key.split('/').filter(Boolean);
  if (!segs.length) return 'Home';
  const named = segs.filter((s) => s !== ':id').map((s) => titleCase(s.replace(/[_-]+/g, ' ')));
  let name = named.join(' › ') || 'Detail';
  if (segs[segs.length - 1] === ':id') name += ' detail';
  return name;
}

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------- Funnels ----------------

export interface FunnelStepResult { key: string; sessions: number; pct: number; dropFromPrev: number }

/**
 * paths: ordered screen keys per session. A session reaches step i if it visited
 * steps 0..i in that order (other screens may sit between them).
 */
export function computeFunnel(paths: string[][], steps: string[]): FunnelStepResult[] {
  const counts = steps.map(() => 0);
  for (const path of paths) {
    let i = 0;
    for (const key of path) {
      if (i < steps.length && key === steps[i]) { counts[i]++; i++; }
    }
  }
  const first = counts[0] || 0;
  return steps.map((key, i) => ({
    key,
    sessions: counts[i],
    pct: first ? round1((counts[i] / first) * 100) : 0,
    dropFromPrev: i === 0 || !counts[i - 1] ? 0 : round1(((counts[i - 1] - counts[i]) / counts[i - 1]) * 100),
  }));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

// ---------------- Research → screen suggestion ----------------

const STOP = new Set('a an the and or but i me my we you it its is was were be been am are to of in on at for with from this that there then than so not no do did does dont didnt cant could would should have has had just really very too also when where which who what how why if as by up out about into after before again get got keep kept page screen app site website'.split(' '));

export const tokens = (s: string): string[] =>
  s.toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map(stem)
    .filter((t) => t.length > 2 && !STOP.has(t));

/** Very small stemmer: enough to match pay/paying/payment, coupon/coupons. */
function stem(t: string): string {
  return t.replace(/(ments|ment|ings|ing|ed|es|s)$/, '') || t;
}

export interface ScreenVocab { id: string; name: string; key: string; words: string[] }

/**
 * Suggest the screen an insight is about, from words on that screen (its name, key
 * and the labels users click there). Returns null when nothing matches.
 * A person must confirm every suggestion.
 */
export function suggestScreen(text: string, screens: ScreenVocab[]): { id: string; matched: string[] } | null {
  const words = new Set(tokens(text));
  // Show people the word as they wrote it ("address"), not its stem ("addres").
  const original = new Map<string, string>();
  for (const w of text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)) if (!original.has(stem(w))) original.set(stem(w), w);
  let best: { id: string; matched: string[]; score: number } | null = null;
  for (const s of screens) {
    const nameToks = new Set(tokens(`${s.name} ${s.key.replace(/[/:]/g, ' ')}`));
    const labelToks = new Set(s.words.flatMap(tokens));
    const matched: string[] = [];
    let score = 0;
    for (const w of words) {
      if (nameToks.has(w)) { score += 2; matched.push(original.get(w) ?? w); }
      else if (labelToks.has(w)) { score += 1; matched.push(original.get(w) ?? w); }
    }
    if (score > 0 && (!best || score > best.score)) best = { id: s.id, matched, score };
  }
  return best ? { id: best.id, matched: best.matched } : null;
}

// ---------------- CSV ----------------

/** RFC 4180-ish CSV parser: quoted fields, escaped quotes, CRLF. The separator (comma, tab or
 *  semicolon, as in Tableau and Excel exports) is read from the first line. Headers are lower-cased
 *  unless keepCase is set. */
export function parseCsv(input: string, opts: { keepCase?: boolean } = {}): Record<string, string>[] {
  input = input.replace(/^\uFEFF/, '');
  const first = input.slice(0, input.search(/\r|\n|$/));
  const count = (ch: string) => first.split(ch).length - 1;
  const sep = [',', '\t', ';'].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], field = '', inQ = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (inQ) {
      if (c === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') inQ = false;
      else field += c;
    } else if (c === '"') inQ = true;
    else if (c === sep) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row);
  const [head, ...body] = rows;
  if (!head) return [];
  const keys = head.map((h) => (opts.keepCase ? h.trim() : h.trim().toLowerCase()));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
