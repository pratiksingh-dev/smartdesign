import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import fstatic from '@fastify/static';
import { randomBytes } from 'node:crypto';
import { mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { q, one, pool } from './db.ts';
import { migrate } from './migrate.ts';
import { ingest, IngestError } from './ingest.ts';
import { listScreens, screenBehaviour, funnelResult, exitRateBetween, type DeviceFilter } from './analytics.ts';
import { suggestScreen, parseCsv, type ScreenVocab } from './rules.ts';
import { SHOT_DIR, enqueueScreenshot } from './screenshots.ts';
import { registerV2, UPLOAD_DIR } from './v2.ts';

const PORT = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);
const SDK_DIST = fileURLToPath(new URL('../../../packages/sdk/dist/', import.meta.url));
const DASHBOARD_DIST = fileURLToPath(new URL('../../dashboard/dist/', import.meta.url));

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 12 * 1024 * 1024, trustProxy: true });

// Ingestion accepts any origin (checked per project); the dashboard API only its own origin.
await app.register(cors, {
  origin: (origin, cb) => cb(null, true),
  credentials: false,
});
app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_req, body, done) => done(null, body));

mkdirSync(SHOT_DIR, { recursive: true });
await app.register(fstatic, { root: SHOT_DIR, prefix: '/screenshots/', decorateReply: false });
if (existsSync(SDK_DIST)) await app.register(fstatic, { root: SDK_DIST, prefix: '/sdk/', decorateReply: false });
await app.register(fstatic, { root: UPLOAD_DIR, prefix: '/uploads/', decorateReply: false });
await registerV2(app);

const Days = z.coerce.number().int().min(1).max(365).default(30);
const Device = z.enum(['all', 'mobile', 'desktop', 'tablet']).default('all');
const uuid = z.string().uuid();

function bad(reply: FastifyReply, status: number, error: string) {
  return reply.code(status).send({ error });
}
const parse = <T extends z.ZodTypeAny>(schema: T, data: unknown, reply: FastifyReply): z.infer<T> | undefined => {
  const r = schema.safeParse(data);
  if (!r.success) { bad(reply, 400, r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')); return undefined; }
  return r.data;
};

async function log(projectId: string, entity: string, entityId: string | null, operation: string, before: unknown, after: unknown, actor = 'user') {
  await pool.query('INSERT INTO change_log (project_id, actor, entity, entity_id, operation, before, after) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [projectId, actor, entity, entityId, operation, before ?? null, after ?? null]);
}

async function projectOfScreen(screenId: string) {
  return one<{ project_id: string }>('SELECT project_id FROM screens WHERE id = $1', [screenId]);
}

// ---------------- Ingestion ----------------
app.post('/api/v1/ingest', async (req, reply) => {
  try {
    const origin = (req.headers.origin as string | undefined) ?? refererOrigin(req);
    const r = await ingest(req.body, origin);
    return reply.code(202).send(r);
  } catch (e) {
    if (e instanceof IngestError) return bad(reply, e.status, e.message);
    throw e;
  }
});
function refererOrigin(req: FastifyRequest): string | null {
  try { return req.headers.referer ? new URL(req.headers.referer).origin : null; } catch { return null; }
}

app.get('/health', async () => ({ ok: true }));

// ---------------- Projects ----------------
app.get('/api/v1/projects', async () =>
  q(`SELECT p.id, p.name, p.public_key, p.created_at, c.name AS client_name, w.name AS workspace_name,
            (SELECT count(*)::int FROM sessions s WHERE s.project_id = p.id) AS sessions,
            (SELECT max(last_seen_at) FROM sessions s WHERE s.project_id = p.id) AS last_event_at
     FROM projects p JOIN clients c ON c.id = p.client_id JOIN workspaces w ON w.id = c.workspace_id ORDER BY p.created_at`));

app.post('/api/v1/projects', async (req, reply) => {
  const b = parse(z.object({ name: z.string().min(1).max(120), client_name: z.string().min(1).max(120) }), req.body, reply);
  if (!b) return;
  const ws = await one<{ id: string }>('SELECT id FROM workspaces ORDER BY created_at LIMIT 1');
  const client = (await one<{ id: string }>('SELECT id FROM clients WHERE workspace_id = $1 AND name = $2', [ws!.id, b.client_name]))
    ?? (await one<{ id: string }>('INSERT INTO clients (workspace_id, name) VALUES ($1, $2) RETURNING id', [ws!.id, b.client_name]));
  const key = 'pk_' + randomBytes(12).toString('hex');
  return one('INSERT INTO projects (client_id, name, public_key) VALUES ($1, $2, $3) RETURNING id, name, public_key', [client!.id, b.name, key]);
});

// ---------------- Screens ----------------
app.get('/api/v1/projects/:id/screens', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const days = parse(Days, (req.query as { days?: string }).days, reply); if (!days) return;
  return listScreens(id, days);
});

app.get('/api/v1/projects/:id/summary', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const days = parse(Days, (req.query as { days?: string }).days, reply); if (!days) return;
  return one(
    `SELECT count(*)::int AS sessions,
            count(*) FILTER (WHERE device = 'mobile')::int AS mobile,
            count(*) FILTER (WHERE device = 'desktop')::int AS desktop
     FROM sessions WHERE project_id = $1 AND started_at > now() - make_interval(days => $2)`, [id, days]);
});

app.get('/api/v1/screens/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const qs = req.query as { days?: string; device?: string };
  const days = parse(Days, qs.days, reply); if (!days) return;
  const device = parse(Device, qs.device, reply) as DeviceFilter; if (!device) return;
  const screen = await one<{ id: string; project_id: string; screen_key: string }>('SELECT * FROM screens WHERE id = $1', [id]);
  if (!screen) return bad(reply, 404, 'screen not found');
  const [behaviour, funnels, insights, designs, hypotheses] = await Promise.all([
    screenBehaviour(id, days, device),
    q<{ id: string; name: string; steps: string[] }>('SELECT id, name, steps FROM funnels WHERE project_id = $1 AND $2 = ANY(steps) ORDER BY created_at', [screen.project_id, screen.screen_key]),
    q(`SELECT * FROM insights WHERE screen_id = $1 ORDER BY link_status = 'confirmed' DESC, created_at DESC`, [id]),
    q('SELECT * FROM designs WHERE screen_id = $1 ORDER BY created_at DESC', [id]),
    q<{ id: string; shipped_at: Date | null }>('SELECT * FROM hypotheses WHERE screen_id = $1 ORDER BY created_at DESC', [id]),
  ]);
  const funnelResults = await Promise.all(funnels.map(async (f) => ({ ...f, result: await funnelResult(screen.project_id, f.steps, days, device) })));
  const measured = await Promise.all(hypotheses.map(async (h) => {
    if (!h.shipped_at) return { ...h, measurement: null };
    const t = new Date(h.shipped_at), span = 14 * 864e5;
    const [before, after] = await Promise.all([exitRateBetween(id, new Date(t.getTime() - span), t), exitRateBetween(id, t, new Date(t.getTime() + span))]);
    return { ...h, measurement: { window_days: 14, before, after } };
  }));
  return { screen, behaviour, funnels: funnelResults, insights, designs, hypotheses: measured };
});

app.patch('/api/v1/screens/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({ name: z.string().min(1).max(120) }), req.body, reply); if (!b) return;
  const before = await one<{ project_id: string; name: string }>('SELECT project_id, name FROM screens WHERE id = $1', [id]);
  if (!before) return bad(reply, 404, 'screen not found');
  const after = await one('UPDATE screens SET name = $2 WHERE id = $1 RETURNING *', [id, b.name]);
  await log(before.project_id, 'screen', id, 'rename', { name: before.name }, { name: b.name });
  return after;
});

app.post('/api/v1/screens/:id/capture', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  enqueueScreenshot(id);
  return reply.code(202).send({ queued: true });
});

// ---------------- Funnels ----------------
app.get('/api/v1/projects/:id/funnels', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const qs = req.query as { days?: string; device?: string };
  const days = parse(Days, qs.days, reply); if (!days) return;
  const device = parse(Device, qs.device, reply) as DeviceFilter; if (!device) return;
  const funnels = await q<{ id: string; name: string; steps: string[] }>('SELECT id, name, steps FROM funnels WHERE project_id = $1 ORDER BY created_at', [id]);
  return Promise.all(funnels.map(async (f) => ({ ...f, result: await funnelResult(id, f.steps, days, device) })));
});

app.post('/api/v1/projects/:id/funnels', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({ name: z.string().min(1).max(120), steps: z.array(z.string().min(1)).min(2).max(12) }), req.body, reply); if (!b) return;
  const f = await one<{ id: string }>('INSERT INTO funnels (project_id, name, steps) VALUES ($1, $2, $3) RETURNING *', [id, b.name, b.steps]);
  await log(id, 'funnel', f!.id, 'create', null, b);
  return f;
});

app.delete('/api/v1/funnels/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const f = await one<{ project_id: string }>('DELETE FROM funnels WHERE id = $1 RETURNING *', [id]);
  if (f) await log(f.project_id, 'funnel', id, 'delete', f, null);
  return reply.code(204).send();
});

// ---------------- Research insights ----------------
const SourceType = z.enum(['interview', 'survey', 'usability_test', 'review', 'support_ticket', 'competitor', 'report', 'other']);
const InsightIn = z.object({
  text: z.string().min(3).max(4000),
  source_type: SourceType.default('other'),
  source_label: z.string().max(200).optional(),
  kind: z.enum(['user', 'market']).optional(),
  screen_id: uuid.optional(),
});

async function vocab(projectId: string): Promise<ScreenVocab[]> {
  return q<ScreenVocab>(
    `SELECT s.id, s.name, s.screen_key AS key,
            COALESCE(array_agg(DISTINCT e.payload->'element'->>'text') FILTER (WHERE e.payload->'element'->>'text' IS NOT NULL), '{}') AS words
     FROM screens s LEFT JOIN events e ON e.screen_id = s.id AND e.type IN ('click', 'rage_click')
     WHERE s.project_id = $1 GROUP BY s.id`, [projectId]);
}

async function addInsight(projectId: string, i: z.infer<typeof InsightIn>, screens: ScreenVocab[]) {
  const kind = i.kind ?? (['competitor', 'report'].includes(i.source_type) ? 'market' : 'user');
  let screenId: string | null = i.screen_id ?? null, status = screenId ? 'confirmed' : 'unlinked', reason: string | null = null;
  if (!screenId) {
    const s = suggestScreen(i.text, screens);
    if (s) { screenId = s.id; status = 'suggested'; reason = `mentions “${s.matched.join('”, “')}”`; }
  }
  return one('INSERT INTO insights (project_id, kind, source_type, source_label, text, screen_id, link_status, link_reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [projectId, kind, i.source_type, i.source_label ?? null, i.text, screenId, status, reason]);
}

app.get('/api/v1/projects/:id/insights', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  return q(`SELECT i.*, s.name AS screen_name FROM insights i LEFT JOIN screens s ON s.id = i.screen_id WHERE i.project_id = $1 ORDER BY i.created_at DESC`, [id]);
});

app.post('/api/v1/projects/:id/insights', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(InsightIn, req.body, reply); if (!b) return;
  return addInsight(id, b, await vocab(id));
});

/** CSV with columns: text, source_type, source_label (header row required). */
app.post('/api/v1/projects/:id/insights/import', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  if (typeof req.body !== 'string') return bad(reply, 400, 'send the CSV as text/csv');
  const rows = parseCsv(req.body);
  if (!rows.length || !('text' in rows[0])) return bad(reply, 400, 'CSV needs a header row with a "text" column');
  const screens = await vocab(id);
  let imported = 0, suggested = 0; const skipped: number[] = [];
  for (const [n, r] of rows.entries()) {
    const st = SourceType.safeParse(r.source_type || 'other');
    const parsed = InsightIn.safeParse({ text: r.text, source_type: st.success ? st.data : 'other', source_label: r.source_label || undefined });
    if (!parsed.success) { skipped.push(n + 2); continue; }
    const row = await addInsight(id, parsed.data, screens) as { link_status: string };
    imported++; if (row.link_status === 'suggested') suggested++;
  }
  await log(id, 'insight', null, 'import', null, { imported, suggested });
  return { imported, suggested, skipped_lines: skipped };
});

app.patch('/api/v1/insights/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({ screen_id: uuid.nullable().optional(), link_status: z.enum(['unlinked', 'suggested', 'confirmed']).optional() }), req.body, reply); if (!b) return;
  const before = await one<{ project_id: string; screen_id: string | null; link_status: string }>('SELECT * FROM insights WHERE id = $1', [id]);
  if (!before) return bad(reply, 404, 'insight not found');
  const screenId = b.screen_id === undefined ? before.screen_id : b.screen_id;
  const status = screenId === null ? 'unlinked' : b.link_status ?? (b.screen_id !== undefined ? 'confirmed' : before.link_status);
  const after = await one('UPDATE insights SET screen_id = $2, link_status = $3 WHERE id = $1 RETURNING *', [id, screenId, status]);
  await log(before.project_id, 'insight', id, 'relink', { screen_id: before.screen_id, link_status: before.link_status }, { screen_id: screenId, link_status: status });
  return after;
});

app.delete('/api/v1/insights/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const row = await one<{ project_id: string }>('DELETE FROM insights WHERE id = $1 RETURNING *', [id]);
  if (row) await log(row.project_id, 'insight', id, 'delete', row, null);
  return reply.code(204).send();
});

// ---------------- Designs (Figma links) ----------------
app.post('/api/v1/screens/:id/designs', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({ label: z.string().min(1).max(120), figma_url: z.string().url().refine((u) => /^https:\/\/(www\.)?figma\.com\//.test(u), 'must be a figma.com link') }), req.body, reply); if (!b) return;
  const p = await projectOfScreen(id); if (!p) return bad(reply, 404, 'screen not found');
  const d = await one<{ id: string }>('INSERT INTO designs (screen_id, label, figma_url) VALUES ($1, $2, $3) RETURNING *', [id, b.label, b.figma_url]);
  await log(p.project_id, 'design', d!.id, 'link', null, b);
  return d;
});

app.delete('/api/v1/designs/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  await pool.query('DELETE FROM designs WHERE id = $1', [id]);
  return reply.code(204).send();
});

// ---------------- Hypotheses ----------------
app.post('/api/v1/screens/:id/hypotheses', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({ statement: z.string().min(5).max(1000), expected: z.string().max(300).optional(), design_id: uuid.optional() }), req.body, reply); if (!b) return;
  const p = await projectOfScreen(id); if (!p) return bad(reply, 404, 'screen not found');
  const h = await one<{ id: string }>('INSERT INTO hypotheses (screen_id, statement, expected, design_id, status) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [id, b.statement, b.expected ?? null, b.design_id ?? null, b.design_id ? 'designing' : 'idea']);
  await log(p.project_id, 'hypothesis', h!.id, 'create', null, b);
  return h;
});

app.patch('/api/v1/hypotheses/:id', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  const b = parse(z.object({
    status: z.enum(['idea', 'designing', 'shipped']).optional(),
    shipped_at: z.string().datetime().optional(),
    design_id: uuid.nullable().optional(),
  }), req.body, reply); if (!b) return;
  const before = await one<{ screen_id: string; status: string; shipped_at: Date | null; design_id: string | null }>('SELECT * FROM hypotheses WHERE id = $1', [id]);
  if (!before) return bad(reply, 404, 'hypothesis not found');
  const status = b.status ?? before.status;
  const shippedAt = status === 'shipped' ? (b.shipped_at ?? before.shipped_at ?? new Date().toISOString()) : null;
  const designId = b.design_id === undefined ? before.design_id : b.design_id;
  const after = await one('UPDATE hypotheses SET status = $2, shipped_at = $3, design_id = $4 WHERE id = $1 RETURNING *', [id, status, shippedAt, designId]);
  const p = await projectOfScreen(before.screen_id);
  await log(p!.project_id, 'hypothesis', id, 'update', before, after);
  return after;
});

app.get('/api/v1/projects/:id/changes', async (req, reply) => {
  const id = parse(uuid, (req.params as { id: string }).id, reply); if (!id) return;
  return q('SELECT * FROM change_log WHERE project_id = $1 ORDER BY created_at DESC LIMIT 100', [id]);
});

// In production the API also serves the built dashboard, so everything lives on one address.
if (existsSync(DASHBOARD_DIST + 'index.html')) {
  await app.register(fstatic, { root: DASHBOARD_DIST, prefix: '/' });
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'Not found' });
  });
}

await migrate();
await app.listen({ port: PORT, host: '0.0.0.0' });
console.log(`API on http://localhost:${PORT}${existsSync(DASHBOARD_DIST + "index.html") ? " (also serving the dashboard)" : ""}`);
