import { z } from 'zod';
import { SCHEMA_VERSION } from '@smartdesign/event-schema';
import { pool, one } from './db.ts';
import { screenKeyFromUrl, screenNameFromKey } from './rules.ts';
import { enqueueScreenshot } from './screenshots.ts';

const num = z.number().finite();
const Event = z.object({
  event_id: z.string().uuid(),
  session_id: z.string().uuid(),
  seq: z.number().int().nonnegative(),
  type: z.enum(['screen_view', 'screen_leave', 'click', 'rage_click', 'dead_click', 'error', 'custom']),
  ts: z.string().datetime(),
  url: z.string().max(2000),
  screen_key: z.string().max(200).optional(),
  title: z.string().max(300).optional(),
  device: z.enum(['mobile', 'tablet', 'desktop']),
  viewport: z.object({ w: num, h: num }),
  doc: z.object({ w: num, h: num }).optional(),
  x: num.min(0).max(1.5).optional(),
  y: num.min(0).max(1.5).optional(),
  element: z.object({ tag: z.string().max(40), selector: z.string().max(300), text: z.string().max(120).optional() }).optional(),
  count: z.number().int().optional(),
  duration_ms: z.number().int().nonnegative().optional(),
  max_scroll: num.min(0).max(1).optional(),
  name: z.string().max(200).optional(),
  props: z.record(z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional(),
});
export const Batch = z.object({
  project_key: z.string().min(3).max(100),
  schema_version: z.number().int(),
  sdk_version: z.string().max(20),
  events: z.array(Event).min(1).max(200),
});

interface ProjectRow { id: string; allowed_origins: string[] }
const projectCache = new Map<string, { p: ProjectRow | null; at: number }>();
const screenCache = new Map<string, string>(); // `${project}|${key}` → screen id

async function projectByKey(key: string): Promise<ProjectRow | null> {
  const hit = projectCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = (await one<ProjectRow>('SELECT id, allowed_origins FROM projects WHERE public_key = $1', [key])) ?? null;
  projectCache.set(key, { p, at: Date.now() });
  return p;
}

async function screenId(projectId: string, key: string, source: 'url' | 'sdk', origin: string | null, sampleUrl: string): Promise<string> {
  const ck = `${projectId}|${key}`;
  const cached = screenCache.get(ck);
  if (cached) return cached;
  const row = await one<{ id: string; inserted: boolean; has_shot: boolean }>(
    `INSERT INTO screens (project_id, screen_key, name, key_source, sample_origin, sample_url)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (project_id, screen_key) DO UPDATE
       SET sample_origin = COALESCE(screens.sample_origin, EXCLUDED.sample_origin)
     RETURNING id, (xmax = 0) AS inserted, screenshot_mobile IS NOT NULL AS has_shot`,
    [projectId, key, screenNameFromKey(key), source, origin, sampleUrl],
  );
  screenCache.set(ck, row!.id);
  if (!row!.has_shot && origin) enqueueScreenshot(row!.id);
  return row!.id;
}

export class IngestError extends Error { constructor(public status: number, msg: string) { super(msg); } }

export async function ingest(raw: unknown, origin: string | null): Promise<{ accepted: number }> {
  const parsed = Batch.safeParse(typeof raw === 'string' ? safeJson(raw) : raw);
  if (!parsed.success) throw new IngestError(400, 'invalid batch: ' + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; '));
  const batch = parsed.data;
  if (batch.schema_version > SCHEMA_VERSION) throw new IngestError(400, 'unsupported schema_version');
  const project = await projectByKey(batch.project_key);
  if (!project) throw new IngestError(401, 'unknown project key');
  if (project.allowed_origins.length && (!origin || !project.allowed_origins.includes(origin))) throw new IngestError(403, 'origin not allowed');

  // Screens first, outside the transaction (they are shared and cached).
  const screenIds = new Map<string, string>();
  for (const e of batch.events) {
    const key = e.screen_key ?? screenKeyFromUrl(e.url);
    if (!screenIds.has(key)) screenIds.set(key, await screenId(project.id, key, e.screen_key ? 'sdk' : 'url', origin, e.url));
  }

  return pool.tx(async (c) => {
    // Sessions (one batch can hold several, though it is normally one).
    const bySession = new Map<string, typeof batch.events>();
    for (const e of batch.events) bySession.set(e.session_id, [...(bySession.get(e.session_id) ?? []), e]);
    for (const [sid, evs] of bySession) {
      const first = evs.reduce((a, b) => (a.seq < b.seq ? a : b));
      const times = evs.map((e) => e.ts).sort();
      const r = await c.query(
        `INSERT INTO sessions (id, project_id, device, entry_url, started_at, last_seen_at, event_count)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET last_seen_at = GREATEST(sessions.last_seen_at, EXCLUDED.last_seen_at),
           started_at = LEAST(sessions.started_at, EXCLUDED.started_at),
           event_count = sessions.event_count + EXCLUDED.event_count
         WHERE sessions.project_id = EXCLUDED.project_id
         RETURNING id`,
        [sid, project.id, first.device, first.url, times[0], times[times.length - 1], evs.length],
      );
      if (!r.rows.length) throw new IngestError(409, 'session belongs to another project');
    }
    let accepted = 0;
    for (const e of batch.events) {
      const sid = screenIds.get(e.screen_key ?? screenKeyFromUrl(e.url))!;
      const { event_id, session_id, seq, type, ts, url, device, ...rest } = e;
      const r = await c.query(
        `INSERT INTO events (id, project_id, session_id, screen_id, type, ts, seq, device, url, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (id) DO NOTHING RETURNING id`,
        [event_id, project.id, session_id, sid, type, ts, seq, device, url, rest],
      );
      accepted += r.rows.length;
    }
    return { accepted };
  });
}

function safeJson(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}
