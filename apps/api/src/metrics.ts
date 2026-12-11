import { q, one, pool } from './db.ts';
import { parseCsv } from './rules.ts';

/* ---------------- Import: CSV rows → step_metrics ---------------- */

export type Mapping =
  | { format: 'long'; step: string; value: string; date?: string | null; platform?: string | null; segment?: string | null }
  | { format: 'wide'; steps: string[]; date?: string | null; platform?: string | null; segment?: string | null };
export type DateFormat = 'auto' | 'dmy' | 'mdy';

export function normPlatform(v: string | undefined | null): string {
  const s = (v ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'total' || s === '(all)') return 'all';
  if (/android/.test(s)) return 'android';
  if (/ios|iphone|ipad|apple/.test(s)) return 'ios';
  if (/web|desktop|mweb|browser/.test(s)) return 'web';
  return s;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function parseDay(v: string, fmt: DateFormat = 'auto'): string | null {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) {
    let a = +m[1], b = +m[2]; const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const dmy = fmt === 'dmy' || (fmt === 'auto' && a > 12);
    if (!dmy && fmt === 'auto' && b > 12) return iso(y, a, b);
    return dmy ? iso(y, b, a) : iso(y, a, b);
  }
  m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})/); // 1 December 2026
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = s.match(/^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})/); // December 1, 2026
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  return null;
}
function iso(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export const parseNum = (v: string | undefined) => {
  const n = Number(String(v ?? '').replace(/[,\s%]/g, ''));
  return Number.isFinite(n) ? Math.round(n) : NaN;
};

/** Guess which columns hold what, from header names and values. */
export function guessMapping(headers: string[], rows: Record<string, string>[]): Mapping {
  const find = (re: RegExp) => headers.find((h) => re.test(h)) ?? null;
  const date = find(/date|day|week|month/i);
  const platform = find(/platform|device|os\b|source/i);
  const numeric = headers.filter((h) => h !== date && h !== platform && rows.slice(0, 20).every((r) => !r[h] || !Number.isNaN(parseNum(r[h]))));
  const text = headers.filter((h) => h !== date && h !== platform && !numeric.includes(h));
  if (text.length >= 1 && numeric.length >= 1) {
    const step = find(/step|stage|event|screen|funnel|measure names/i) ?? text[0];
    const value = find(/users|count|value|measure values|sessions|number/i) ?? numeric[0];
    const segment = text.find((h) => h !== step && /persona|segment|employment|cohort|user type|customer type/i.test(h));
    return { format: 'long', step, value, date, platform, ...(segment ? { segment } : {}) };
  }
  const segment = text.find((h) => /persona|segment|employment|cohort|user type|customer type/i.test(h));
  return { format: 'wide', steps: numeric, date, platform, ...(segment ? { segment } : {}) };
}

export function previewCsv(csv: string) {
  const rows = parseCsv(csv, { keepCase: true });
  const headers = rows.length ? Object.keys(rows[0]) : [];
  return { headers, sample: rows.slice(0, 8), total: rows.length, guess: guessMapping(headers, rows) };
}

interface StepRow { id: string; name: string; source_label: string | null; position: number }

export async function importCsv(flowId: string, csv: string, mapping: Mapping, opts: { dateFormat?: DateFormat; createSteps?: boolean }) {
  const rows = parseCsv(csv, { keepCase: true });
  if (!rows.length) throw new Error('The file has no rows.');
  let steps = await q<StepRow>('SELECT id, name, source_label, position FROM flow_steps WHERE flow_id = $1 ORDER BY position', [flowId]);
  const today = new Date().toISOString().slice(0, 10);

  // 1. Long list of (label, platform, day, users)
  const points: { label: string; platform: string; day: string; users: number; segment: string }[] = [];
  const badDates = new Set<string>();
  for (const r of rows) {
    const day = mapping.date ? parseDay(r[mapping.date] ?? '', opts.dateFormat) : today;
    if (!day) { badDates.add(r[mapping.date!] ?? ''); continue; }
    const platform = mapping.platform ? normPlatform(r[mapping.platform]) : 'all';
    const segment = mapping.segment ? (r[mapping.segment] ?? '').trim().replace(/^\(all\)$/i, '') : '';
    if (mapping.format === 'long') {
      const label = (r[mapping.step] ?? '').trim(), users = parseNum(r[mapping.value]);
      if (label && !Number.isNaN(users)) points.push({ label, platform, day, users, segment });
    } else {
      for (const col of mapping.steps) {
        const users = parseNum(r[col]);
        if (!Number.isNaN(users)) points.push({ label: col.trim(), platform, day, users, segment });
      }
    }
  }
  if (!points.length) throw new Error(badDates.size ? `No dates could be read, for example “${[...badDates][0]}”. Try another date format.` : 'No numbers found in the chosen columns.');

  // 2. Match labels to steps; optionally create missing steps, ordered by how many people reach them.
  const key = (s: string) => s.trim().toLowerCase();
  const byLabel = new Map<string, StepRow>();
  for (const s of steps) { byLabel.set(key(s.name), s); if (s.source_label) byLabel.set(key(s.source_label), s); }
  const labels = [...new Set(points.map((p) => p.label))];
  const unknown = labels.filter((l) => !byLabel.has(key(l)));
  if (unknown.length && (opts.createSteps || steps.length === 0)) {
    const totals = new Map<string, number>();
    for (const p of points) if (unknown.includes(p.label)) totals.set(p.label, (totals.get(p.label) ?? 0) + p.users);
    const order = mapping.format === 'wide' ? unknown : [...unknown].sort((a, b) => totals.get(b)! - totals.get(a)!);
    let pos = steps.length ? Math.max(...steps.map((s) => s.position)) + 1 : 0;
    for (const l of order) {
      const s = await one<StepRow>('INSERT INTO flow_steps (flow_id, position, name, source_label) VALUES ($1, $2, $3, $3) RETURNING id, name, source_label, position', [flowId, pos++, l]);
      byLabel.set(key(l), s!);
      // keep new steps visible when the flow has paths: they join the default path
      await q('INSERT INTO path_steps (path_id, step_id) SELECT id, $2 FROM flow_paths WHERE flow_id = $1 AND is_default', [flowId, s!.id]);
    }
    steps = await q<StepRow>('SELECT id, name, source_label, position FROM flow_steps WHERE flow_id = $1 ORDER BY position', [flowId]);
  }

  // 3. Sum duplicates, then upsert.
  const agg = new Map<string, number>();
  for (const p of points) {
    const s = byLabel.get(key(p.label));
    if (!s) continue;
    const k = `${s.id}|${p.platform}|${p.day}|${p.segment}`;
    agg.set(k, (agg.get(k) ?? 0) + p.users);
  }
  const entries = [...agg.entries()].map(([k, users]) => { const [step_id, platform, day, segment] = k.split('|'); return { step_id, platform, day, segment, users }; });
  // "all" rows are only kept when the file has no per-platform rows for that step and day.
  const hasPlatform = new Set(entries.filter((e) => e.platform !== 'all').map((e) => `${e.step_id}|${e.day}|${e.segment}`));
  const keep = entries.filter((e) => e.platform !== 'all' || !hasPlatform.has(`${e.step_id}|${e.day}|${e.segment}`));
  for (let i = 0; i < keep.length; i += 500) {
    const chunk = keep.slice(i, i + 500);
    await pool.query(
      `INSERT INTO step_metrics (step_id, platform, day, users, segment)
       SELECT * FROM unnest($1::uuid[], $2::text[], $3::date[], $4::int[], $5::text[])
       ON CONFLICT (step_id, platform, day, segment) DO UPDATE SET users = EXCLUDED.users`,
      [chunk.map((e) => e.step_id), chunk.map((e) => e.platform), chunk.map((e) => e.day), chunk.map((e) => e.users), chunk.map((e) => e.segment)]);
  }
  const days = new Set(keep.map((e) => e.day));
  return {
    rows: rows.length, saved: keep.length,
    days: days.size, from: [...days].sort()[0], to: [...days].sort().at(-1),
    platforms: [...new Set(keep.map((e) => e.platform))],
    segments: [...new Set(keep.map((e) => e.segment).filter(Boolean))].sort(),
    unmatched: labels.filter((l) => !byLabel.has(key(l))),
    skipped_dates: badDates.size,
  };
}

/* ---------------- Reading: funnels ---------------- */

export interface FunnelStep { id: string; name: string; users: number; pct: number; dropFromPrev: number }
export interface Funnel { platform: string; steps: FunnelStep[]; conversion: number | null }

/** Latest day with data for this flow; periods are anchored there so imported history keeps working. */
export async function anchorDay(flowId: string): Promise<string | null> {
  const r = await one<{ d: string | null }>(
    `SELECT to_char(max(m.day), 'YYYY-MM-DD') AS d FROM step_metrics m JOIN flow_steps s ON s.id = m.step_id WHERE s.flow_id = $1`, [flowId]);
  return r?.d ?? null;
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/**
 * One number per step, platform and day. With a segment: that segment's rows. Without: the
 * everyone row ('') when the data has one, else the sum of the segments.
 * `where` filters step_metrics (alias m); `seg` is the SQL parameter holding the segment or NULL.
 */
const daily = (where: string, seg: string) => `
  SELECT m.step_id, m.platform, m.day,
         COALESCE(max(m.users) FILTER (WHERE m.segment = ''), sum(m.users))::int AS users
  FROM step_metrics m
  WHERE ${where} AND (${seg}::text IS NULL OR m.segment = ${seg}::text)
  GROUP BY 1, 2, 3`;

/** Users per step and platform between two days (inclusive). Platform "all" = sum of platforms. */
async function totals(flowId: string, from: string, to: string, segment: string | null) {
  return q<{ step_id: string; platform: string; users: number }>(
    `SELECT d.step_id, d.platform, sum(d.users)::int AS users
     FROM (${daily('m.step_id IN (SELECT id FROM flow_steps WHERE flow_id = $1) AND m.day BETWEEN $2::date AND $3::date', '$4')}) d
     GROUP BY 1, 2`, [flowId, from, to, segment]);
}

function build(steps: { id: string; name: string }[], usersOf: (stepId: string) => number, platform: string): Funnel {
  const first = usersOf(steps[0]?.id ?? '') || 0;
  const out: FunnelStep[] = steps.map((s, i) => {
    const u = usersOf(s.id);
    const prev = i ? usersOf(steps[i - 1].id) : u;
    return { id: s.id, name: s.name, users: u, pct: first ? round1((100 * u) / first) : 0, dropFromPrev: i && prev ? round1(100 - (100 * u) / prev) : 0 };
  });
  return { platform, steps: out, conversion: first && steps.length > 1 ? round1((100 * usersOf(steps.at(-1)!.id)) / first) : null };
}
const round1 = (n: number) => Math.round(n * 10) / 10;

export async function flowFunnels(flowId: string, days: number, steps: { id: string; name: string }[], segment: string | null = null) {
  const anchor = await anchorDay(flowId);
  if (!anchor || !steps.length) return { anchor, from: null, to: null, platforms: [] as string[], funnels: [] as Funnel[], previous: null as Funnel | null };
  const from = addDays(anchor, -(days - 1));
  const rows = await totals(flowId, from, anchor, segment);
  const prevRows = await totals(flowId, addDays(from, -days), addDays(from, -1), segment);
  const platforms = [...new Set(rows.map((r) => r.platform))].filter((p) => p !== 'all').sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  const sum = (rs: typeof rows, stepId: string, platform: string) =>
    rs.filter((r) => r.step_id === stepId && (platform === 'all' ? true : r.platform === platform)).reduce((a, r) => a + r.users, 0);
  const funnels = [build(steps, (id) => sum(rows, id, 'all'), 'all'), ...platforms.map((p) => build(steps, (id) => sum(rows, id, p), p))];
  const previous = prevRows.length ? build(steps, (id) => sum(prevRows, id, 'all'), 'all') : null;
  return { anchor, from, to: anchor, platforms, funnels, previous };
}
const ORDER = ['android', 'ios', 'web'];

/** Daily conversion first → last step, for the trend line. */
export async function flowTrend(flowId: string, days: number, steps: { id: string }[], platform: string, segment: string | null = null) {
  const anchor = await anchorDay(flowId);
  if (!anchor || steps.length < 2) return [];
  const from = addDays(anchor, -(days - 1));
  const rows = await q<{ day: string; first: number; last: number }>(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day,
            sum(users) FILTER (WHERE step_id = $2)::int AS first,
            sum(users) FILTER (WHERE step_id = $3)::int AS last
     FROM (${daily('m.step_id IN ($2, $3) AND m.day BETWEEN $4::date AND $5::date', '$6')}) d WHERE ($1 = 'all' OR platform = $1)
     GROUP BY 1 ORDER BY 1`, [platform, steps[0].id, steps.at(-1)!.id, from, anchor, segment]);
  return rows.filter((r) => r.first).map((r) => ({ day: r.day, first: r.first, last: r.last ?? 0, conversion: round1((100 * (r.last ?? 0)) / r.first) }));
}

/** Share of people at a step who reach the next step, in a date window. */
export async function stepConversion(stepId: string, nextId: string, from: string, to: string, platform = 'all', segment: string | null = null) {
  const r = await one<{ a: number | null; b: number | null }>(
    `SELECT sum(users) FILTER (WHERE step_id = $1)::int AS a, sum(users) FILTER (WHERE step_id = $2)::int AS b
     FROM (${daily('m.step_id IN ($1, $2) AND m.day BETWEEN $3::date AND $4::date', '$6')}) d WHERE ($5 = 'all' OR platform = $5)`,
    [stepId, nextId, from, to, platform, segment]);
  return r?.a ? { users: r.a, next: r.b ?? 0, rate: round1((100 * (r.b ?? 0)) / r.a) } : null;
}
export { addDays };
