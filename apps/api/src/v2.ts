import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { q, one, pool } from './db.ts';
import { checkPassword, endSession, hashPassword, HttpError, orgRole, productRole, requireProduct, requireUser, startSession, currentUser, type User } from './auth.ts';
import { changed, setWhere, subscribe } from './realtime.ts';
import { addDays, flowFunnels, flowTrend, importCsv, previewCsv, stepConversion, type Mapping } from './metrics.ts';
import { listViews, viewCsv, TableauError } from './tableau.ts';
import { parseCsv, suggestScreen } from './rules.ts';
import { seedDemo } from './seed.ts';

import { UPLOAD_DIR } from './paths.ts';
export { UPLOAD_DIR };

// Slow down password guessing: at most 8 failed logins per email, and 40 per IP (an office
// shares one address), in 15 minutes.
const failed = new Map<string, number[]>();
function throttled(keys: string[]) {
  const now = Date.now();
  return keys.some((k) => (failed.get(k) ?? []).filter((t) => now - t < 15 * 60e3).length >= (k.startsWith('ip:') ? 40 : 8));
}
function fail(keys: string[]) {
  const now = Date.now();
  for (const k of keys) failed.set(k, [...(failed.get(k) ?? []).filter((t) => now - t < 15 * 60e3), now]);
}

const id = z.string().uuid();
const Platform = z.enum(['android', 'ios', 'web']);
const PlatformFilter = z.enum(['all', 'android', 'ios', 'web']).default('all');
const Days = z.coerce.number().int().min(1).max(365).default(30);
const Role = z.enum(['admin', 'editor', 'viewer']);
const figmaUrl = z.string().url().refine((u) => /^https:\/\/([\w-]+\.)?figma\.com\//.test(u), 'must be a figma.com link');

function parse<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'value'}: ${i.message}`).join('; '));
  return r.data;
}
const P = (req: FastifyRequest) => req.params as Record<string, string>;
const Q = (req: FastifyRequest) => req.query as Record<string, string | undefined>;

async function activity(productId: string, actor: User, summary: string, link?: string) {
  await q('INSERT INTO activity (product_id, actor_id, summary, link) VALUES ($1, $2, $3, $4)', [productId, actor.id, summary, link ?? null]);
  changed(productId, 'activity');
}

// ---- lookups: every route resolves its product, then checks the role ----
async function flowCtx(req: FastifyRequest, flowId: string, min: 'viewer' | 'editor' | 'admin' = 'viewer') {
  const f = await one<{ id: string; product_id: string; name: string }>('SELECT id, product_id, name FROM flows WHERE id = $1', [parse(id, flowId)]);
  if (!f) throw new HttpError(404, 'Flow not found');
  return { flow: f, ...(await requireProduct(req, f.product_id, min)) };
}
async function stepCtx(req: FastifyRequest, stepId: string, min: 'viewer' | 'editor' | 'admin' = 'viewer') {
  const s = await one<{ id: string; flow_id: string; name: string; position: number; product_id: string; flow_name: string }>(
    'SELECT s.id, s.flow_id, s.name, s.position, f.product_id, f.name AS flow_name FROM flow_steps s JOIN flows f ON f.id = s.flow_id WHERE s.id = $1', [parse(id, stepId)]);
  if (!s) throw new HttpError(404, 'Step not found');
  return { step: s, ...(await requireProduct(req, s.product_id, min)) };
}
const stepsOf = (flowId: string) => q<{ id: string; name: string; position: number; source_label: string | null }>(
  'SELECT id, name, position, source_label FROM flow_steps WHERE flow_id = $1 ORDER BY position', [flowId]);

interface PathRow { id: string; name: string; description: string | null; segment: string | null; position: number; is_default: boolean; step_ids: string[] }
const pathsOf = (flowId: string) => q<PathRow>(
  `SELECT p.id, p.name, p.description, p.segment, p.position, p.is_default,
          coalesce(array_agg(ps.step_id::text) FILTER (WHERE ps.step_id IS NOT NULL), '{}') AS step_ids
   FROM flow_paths p LEFT JOIN path_steps ps ON ps.path_id = p.id WHERE p.flow_id = $1
   GROUP BY p.id ORDER BY p.position, p.created_at`, [flowId]);

/** The flow's steps as seen on one path: the asked path, else the default path, else all steps. */
async function resolvePath(flowId: string, pathId?: string | null) {
  const all = await stepsOf(flowId);
  const paths = await pathsOf(flowId);
  const path = paths.find((p) => p.id === pathId) ?? paths.find((p) => p.is_default) ?? paths[0] ?? null;
  const steps = path ? all.filter((s) => path.step_ids.includes(s.id)) : all;
  return { all, paths, path, steps };
}
const SCREEN_COLS = 'id, step_id, platform, image_file, figma_url, title, position, path_id, updated_at';

function saveImage(dataUrl: string): string {
  const m = dataUrl.match(/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/);
  if (!m) throw new HttpError(400, 'Upload a PNG, JPG, WebP or GIF image.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw new HttpError(413, 'Images can be at most 8 MB.');
  const name = `${randomUUID()}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
  writeFileSync(UPLOAD_DIR + name, buf);
  return name;
}

async function suggestStep(productId: string, text: string) {
  const vocab = await q<{ id: string; name: string; key: string }>(
    `SELECT s.id, s.name || ' ' || f.name AS name, coalesce(s.source_label, '') AS key FROM flow_steps s JOIN flows f ON f.id = s.flow_id WHERE f.product_id = $1`, [productId]);
  return suggestScreen(text, vocab.map((v) => ({ ...v, words: [] })));
}

export async function registerV2(app: FastifyInstance) {
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.message });
    if (err instanceof TableauError) return reply.code(502).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Something went wrong on the server.' });
  });

  /* ================= Accounts ================= */

  app.get('/api/v2/bootstrap', async (req) => {
    const users = await one<{ n: number }>('SELECT count(*)::int AS n FROM users');
    return { needsSetup: users!.n === 0, user: await currentUser(req) };
  });

  app.post('/api/v2/setup', async (req, reply) => {
    const b = parse(z.object({ org_name: z.string().trim().min(1).max(120), product_name: z.string().trim().min(1).max(120), name: z.string().trim().min(1).max(120), email: z.string().trim().toLowerCase().email(), password: z.string().min(8, 'at least 8 characters'), demo: z.boolean().default(true) }), req.body);
    const n = await one<{ n: number }>('SELECT count(*)::int AS n FROM users');
    if (n!.n > 0) throw new HttpError(409, 'This SmartDesign is already set up. Log in instead.');
    const u = await one<User>('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name', [b.email, b.name, hashPassword(b.password)]);
    const o = await one<{ id: string }>('INSERT INTO organizations (name) VALUES ($1) RETURNING id', [b.org_name]);
    await q("INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, 'owner')", [o!.id, u!.id]);
    await q('INSERT INTO products (org_id, name) VALUES ($1, $2)', [o!.id, b.product_name]);
    if (b.demo) await seedDemo(o!.id, u!.id);
    await startSession(reply, u!.id);
    return { user: u };
  });

  app.post('/api/v2/login', async (req, reply) => {
    const b = parse(z.object({ email: z.string().trim().toLowerCase(), password: z.string() }), req.body);
    const keys = [`e:${b.email}`, `ip:${req.ip}`];
    if (throttled(keys)) throw new HttpError(429, 'Too many attempts. Wait 15 minutes and try again.');
    const u = await one<User & { password_hash: string }>('SELECT * FROM users WHERE email = $1', [b.email]);
    if (!u || !checkPassword(b.password, u.password_hash)) { fail(keys); throw new HttpError(401, 'Wrong email or password.'); }
    await startSession(reply, u.id);
    return { user: { id: u.id, email: u.email, name: u.name } };
  });
  app.post('/api/v2/logout', async (req, reply) => { await endSession(req, reply); return { ok: true }; });

  app.get('/api/v2/me', async (req) => {
    const user = await requireUser(req);
    const org = await one<{ id: string; name: string; role: string }>(
      'SELECT o.id, o.name, m.role FROM org_members m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = $1 ORDER BY o.created_at LIMIT 1', [user.id]);
    if (!org) return { user, org: null, products: [] };
    const products = await q<{ id: string; name: string; platforms: string[]; role: string }>(
      `SELECT p.id, p.name, p.platforms, CASE WHEN $3 IN ('owner', 'admin') THEN 'admin' ELSE pm.role END AS role
       FROM products p LEFT JOIN product_members pm ON pm.product_id = p.id AND pm.user_id = $1
       WHERE p.org_id = $2 AND ($3 IN ('owner', 'admin') OR pm.role IS NOT NULL) ORDER BY p.created_at`, [user.id, org.id, org.role]);
    const unread = await one<{ n: number }>('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [user.id]);
    return { user, org, products, unread: unread!.n };
  });

  app.get('/api/v2/invites/:token', async (req) => {
    const inv = await one<{ email: string; org: string; product: string | null; accepted_at: string | null }>(
      `SELECT i.email, o.name AS org, p.name AS product, i.accepted_at FROM invites i JOIN organizations o ON o.id = i.org_id LEFT JOIN products p ON p.id = i.product_id WHERE i.token = $1`, [P(req).token]);
    if (!inv) throw new HttpError(404, 'This invite link is not valid.');
    if (inv.accepted_at) throw new HttpError(410, 'This invite was already used. Log in instead.');
    const exists = await one('SELECT 1 FROM users WHERE email = $1', [inv.email]);
    return { ...inv, has_account: !!exists };
  });

  app.post('/api/v2/invites/:token/accept', async (req, reply) => {
    const b = parse(z.object({ name: z.string().trim().max(120).optional(), password: z.string().min(8, 'at least 8 characters') }), req.body);
    const inv = await one<{ token: string; org_id: string; product_id: string | null; email: string; org_role: string; product_role: string | null; accepted_at: string | null }>(
      'SELECT * FROM invites WHERE token = $1', [P(req).token]);
    if (!inv || inv.accepted_at) throw new HttpError(404, 'This invite link is not valid any more.');
    let u = await one<User & { password_hash: string }>('SELECT * FROM users WHERE email = $1', [inv.email]);
    if (u) { if (!checkPassword(b.password, u.password_hash)) throw new HttpError(401, 'That is not the password of this account.'); }
    else {
      if (!b.name) throw new HttpError(400, 'name: required');
      u = await one('INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING *', [inv.email, b.name, hashPassword(b.password)]);
    }
    await q(`INSERT INTO org_members (org_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (org_id, user_id) DO NOTHING`, [inv.org_id, u!.id, inv.org_role]);
    if (inv.product_id && inv.product_role)
      await q(`INSERT INTO product_members (product_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (product_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [inv.product_id, u!.id, inv.product_role]);
    await q('UPDATE invites SET accepted_at = now() WHERE token = $1', [inv.token]);
    if (inv.product_id) await activity(inv.product_id, u!, 'joined the product');
    await startSession(reply, u!.id);
    return { ok: true };
  });

  /* ================= Products, members ================= */

  app.post('/api/v2/products', async (req) => {
    const user = await requireUser(req);
    const b = parse(z.object({ name: z.string().trim().min(1).max(120), platforms: z.array(Platform).min(1).default(['android', 'ios', 'web']) }), req.body);
    const m = await one<{ org_id: string; role: string }>('SELECT org_id, role FROM org_members WHERE user_id = $1 LIMIT 1', [user.id]);
    if (!m || !['owner', 'admin'].includes(m.role)) throw new HttpError(403, 'Only organization admins can add products.');
    return one('INSERT INTO products (org_id, name, platforms) VALUES ($1, $2, $3) RETURNING *', [m.org_id, b.name, b.platforms]);
  });

  app.patch('/api/v2/products/:pid', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    const b = parse(z.object({ name: z.string().trim().min(1).max(120).optional(), platforms: z.array(Platform).min(1).optional() }), req.body);
    const p = await one('UPDATE products SET name = coalesce($2, name), platforms = coalesce($3, platforms) WHERE id = $1 RETURNING *', [P(req).pid, b.name ?? null, b.platforms ?? null]);
    await activity(P(req).pid, user, 'updated product settings');
    return p;
  });

  app.get('/api/v2/products/:pid/members', async (req) => {
    const { role } = await requireProduct(req, P(req).pid);
    const pid = P(req).pid;
    const members = await q(
      `SELECT u.id, u.name, u.email, om.role AS org_role,
              CASE WHEN om.role IN ('owner', 'admin') THEN 'admin' ELSE pm.role END AS role
       FROM products p JOIN org_members om ON om.org_id = p.org_id JOIN users u ON u.id = om.user_id
       LEFT JOIN product_members pm ON pm.product_id = p.id AND pm.user_id = u.id
       WHERE p.id = $1 AND (om.role IN ('owner', 'admin') OR pm.role IS NOT NULL) ORDER BY u.name`, [pid]);
    const invites = role === 'admin' ? await q(`SELECT token, email, product_role AS role, created_at FROM invites WHERE product_id = $1 AND accepted_at IS NULL ORDER BY created_at DESC`, [pid]) : [];
    return { members, invites };
  });

  app.post('/api/v2/products/:pid/invites', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), role: Role }), req.body);
    const p = await one<{ org_id: string }>('SELECT org_id FROM products WHERE id = $1', [P(req).pid]);
    const existing = await one<{ id: string }>('SELECT u.id FROM users u JOIN org_members m ON m.user_id = u.id AND m.org_id = $2 WHERE u.email = $1', [b.email, p!.org_id]);
    if (existing) {
      await q(`INSERT INTO product_members (product_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (product_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [P(req).pid, existing.id, b.role]);
      await activity(P(req).pid, user, `gave ${b.email} the ${b.role} role`);
      changed(P(req).pid, 'members');
      return { added: true };
    }
    const token = randomBytes(18).toString('base64url');
    await q(`INSERT INTO invites (token, org_id, product_id, email, product_role, created_by) VALUES ($1, $2, $3, $4, $5, $6)`, [token, p!.org_id, P(req).pid, b.email, b.role, user.id]);
    changed(P(req).pid, 'members');
    return { token };
  });

  app.delete('/api/v2/products/:pid/invites/:token', async (req, reply) => {
    await requireProduct(req, P(req).pid, 'admin');
    await q('DELETE FROM invites WHERE token = $1 AND product_id = $2', [P(req).token, P(req).pid]);
    changed(P(req).pid, 'members');
    return reply.code(204).send();
  });

  app.patch('/api/v2/products/:pid/members/:uid', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    const b = parse(z.object({ role: Role }), req.body);
    const target = await one<{ name: string; org_role: string }>(
      'SELECT u.name, m.role AS org_role FROM users u JOIN org_members m ON m.user_id = u.id JOIN products p ON p.org_id = m.org_id WHERE u.id = $1 AND p.id = $2', [parse(id, P(req).uid), P(req).pid]);
    if (!target) throw new HttpError(404, 'Member not found');
    if (target.org_role !== 'member') throw new HttpError(400, `${target.name} is an organization ${target.org_role} and is admin of every product.`);
    await q(`INSERT INTO product_members (product_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT (product_id, user_id) DO UPDATE SET role = EXCLUDED.role`, [P(req).pid, P(req).uid, b.role]);
    await activity(P(req).pid, user, `made ${target.name} ${b.role === 'admin' ? 'an' : 'a'} ${b.role}`);
    changed(P(req).pid, 'members');
    return { ok: true };
  });

  app.delete('/api/v2/products/:pid/members/:uid', async (req, reply) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    if (P(req).uid === user.id) throw new HttpError(400, 'You cannot remove yourself.');
    const r = await one<{ name: string }>('DELETE FROM product_members pm USING users u WHERE pm.product_id = $1 AND pm.user_id = $2 AND u.id = pm.user_id RETURNING u.name', [P(req).pid, parse(id, P(req).uid)]);
    if (r) await activity(P(req).pid, user, `removed ${r.name}`);
    changed(P(req).pid, 'members');
    return reply.code(204).send();
  });

  /* ================= Live updates ================= */

  app.get('/api/v2/products/:pid/stream', async (req, reply) => {
    const { user } = await requireProduct(req, P(req).pid);
    reply.hijack();
    subscribe(P(req).pid, Q(req).client ?? randomUUID(), user, reply);
  });
  app.post('/api/v2/products/:pid/presence', async (req) => {
    await requireProduct(req, P(req).pid);
    const b = parse(z.object({ client: z.string().max(64), where: z.string().max(200) }), req.body);
    return { ok: setWhere(P(req).pid, b.client, b.where) };
  });

  /* ================= Flows ================= */

  app.get('/api/v2/products/:pid/flows', async (req) => {
    await requireProduct(req, P(req).pid);
    const days = parse(Days, Q(req).days), platform = parse(PlatformFilter, Q(req).platform);
    const flows = await q<{ id: string; name: string; area: string; description: string | null; owner_name: string | null; notes: number; ideas: number; comments: number }>(
      `SELECT f.id, f.name, f.area, f.description, u.name AS owner_name,
              (SELECT count(*)::int FROM notes n JOIN flow_steps s ON s.id = n.step_id WHERE s.flow_id = f.id AND n.status = 'confirmed') AS notes,
              (SELECT count(*)::int FROM ideas i JOIN flow_steps s ON s.id = i.step_id WHERE s.flow_id = f.id AND i.status <> 'shipped') AS ideas,
              (SELECT count(*)::int FROM comments c WHERE c.target_type = 'flow' AND c.target_id = f.id AND c.resolved_at IS NULL AND c.parent_id IS NULL) AS comments
       FROM flows f LEFT JOIN users u ON u.id = f.owner_id WHERE f.product_id = $1 ORDER BY f.area, f.created_at`, [P(req).pid]);
    return Promise.all(flows.map(async (f) => {
      const { steps, path, paths } = await resolvePath(f.id);
      const shots = await q<{ step_id: string; platform: string; image_file: string | null }>(
        'SELECT step_id, platform, image_file FROM step_screens WHERE step_id = ANY($1::uuid[]) AND image_file IS NOT NULL ORDER BY position', [steps.map((s) => s.id)]);
      const fx = await flowFunnels(f.id, days, steps, path?.segment ?? null);
      const fun = fx.funnels.find((x) => x.platform === platform) ?? null;
      const worst = fun?.steps.slice(1).reduce<null | (typeof fun.steps)[number]>((a, s) => (!a || s.dropFromPrev > a.dropFromPrev ? s : a), null) ?? null;
      const worstIdx = worst ? fun!.steps.indexOf(worst) : -1;
      const worstPlatform = worst ? fx.funnels.filter((x) => x.platform !== 'all').map((x) => ({ p: x.platform, d: x.steps.at(worstIdx)?.dropFromPrev ?? 0 })).sort((a, b) => b.d - a.d)[0] ?? null : null;
      return {
        ...f, steps: steps.map((s) => ({ id: s.id, name: s.name, image: shots.find((x) => x.step_id === s.id && x.platform === (platform === 'all' ? 'android' : platform))?.image_file ?? shots.find((x) => x.step_id === s.id)?.image_file ?? null })),
        conversion: fun?.conversion ?? null, previous: platform === 'all' ? fx.previous?.conversion ?? null : null, started: fun?.steps[0]?.users ?? 0,
        // "worst" names the screen people leave from: of those who reach it, drop% never reach the next step
        worst: worst && worst.dropFromPrev > 0 ? { step_id: fun!.steps[worstIdx - 1].id, name: fun!.steps[worstIdx - 1].name, users: fun!.steps[worstIdx - 1].users, next: worst.name, drop: worst.dropFromPrev, platform: worstPlatform?.p ?? null } : null,
        has_data: !!fx.anchor, to: fx.to, paths: paths.length, path: path ? { id: path.id, name: path.name } : null,
      };
    }));
  });

  app.post('/api/v2/products/:pid/flows', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'editor');
    const b = parse(z.object({ name: z.string().trim().min(1).max(120), area: z.string().trim().max(60).default('General'), description: z.string().max(1000).optional(), steps: z.array(z.string().trim().min(1).max(120)).max(30).default([]) }), req.body);
    const f = await one<{ id: string }>('INSERT INTO flows (product_id, name, area, description, owner_id) VALUES ($1, $2, $3, $4, $5) RETURNING id', [P(req).pid, b.name, b.area || 'General', b.description ?? null, user.id]);
    for (const [i, s] of b.steps.entries()) await q('INSERT INTO flow_steps (flow_id, position, name) VALUES ($1, $2, $3)', [f!.id, i, s]);
    await activity(P(req).pid, user, `created the flow ${b.name}`, `/flows/${f!.id}`);
    changed(P(req).pid, 'flows');
    return f;
  });

  app.get('/api/v2/flows/:fid', async (req) => {
    const { flow, role } = await flowCtx(req, P(req).fid);
    const days = parse(Days, Q(req).days), platform = parse(PlatformFilter, Q(req).platform);
    const detail = await one('SELECT f.*, u.name AS owner_name FROM flows f LEFT JOIN users u ON u.id = f.owner_id WHERE f.id = $1', [flow.id]);
    const { all, paths, path, steps } = await resolvePath(flow.id, Q(req).path);
    const screens = await q(`SELECT ${SCREEN_COLS} FROM step_screens WHERE step_id = ANY($1::uuid[]) AND (path_id IS NULL OR path_id = $2::uuid) ORDER BY position`, [steps.map((s) => s.id), path?.id ?? null]);
    const counts = await q<{ step_id: string; notes: number; ideas: number; comments: number }>(
      `SELECT s.id AS step_id,
              (SELECT count(*)::int FROM notes n WHERE n.step_id = s.id AND n.status = 'confirmed') AS notes,
              (SELECT count(*)::int FROM ideas i WHERE i.step_id = s.id) AS ideas,
              (SELECT count(*)::int FROM comments c WHERE c.target_type = 'step' AND c.target_id = s.id AND c.resolved_at IS NULL AND c.parent_id IS NULL) AS comments
       FROM flow_steps s WHERE s.flow_id = $1`, [flow.id]);
    const fx = await flowFunnels(flow.id, days, steps, path?.segment ?? null);
    const trend = await flowTrend(flow.id, days, steps, platform, path?.segment ?? null);
    const imports = await q('SELECT i.source, i.label, i.rows, i.created_at, u.name AS by FROM imports i LEFT JOIN users u ON u.id = i.created_by WHERE i.flow_id = $1 ORDER BY i.created_at DESC LIMIT 5', [flow.id]);
    const shipped = await q(`SELECT i.id, i.statement, i.shipped_at, s.name AS step FROM ideas i JOIN flow_steps s ON s.id = i.step_id WHERE s.flow_id = $1 AND i.status = 'shipped' ORDER BY i.shipped_at`, [flow.id]);
    const segs = await q<{ segment: string }>(`SELECT DISTINCT segment FROM step_metrics WHERE step_id = ANY($1::uuid[]) AND segment <> '' ORDER BY 1`, [all.map((s) => s.id)]);
    return { flow: detail, role, all_steps: all, paths, path: path?.id ?? null, segments: segs.map((x) => x.segment), steps: steps.map((s) => ({ ...s, screens: screens.filter((x) => (x as { step_id: string }).step_id === s.id), ...counts.find((c) => c.step_id === s.id) })), ...fx, trend, imports, shipped };
  });

  app.patch('/api/v2/flows/:fid', async (req) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    const b = parse(z.object({ name: z.string().trim().min(1).max(120).optional(), area: z.string().trim().min(1).max(60).optional(), description: z.string().max(1000).nullable().optional(), owner_id: id.nullable().optional() }), req.body);
    await q(`UPDATE flows SET name = coalesce($2, name), area = coalesce($3, area), description = CASE WHEN $5 THEN $4 ELSE description END,
             owner_id = CASE WHEN $7 THEN $6::uuid ELSE owner_id END WHERE id = $1`,
      [flow.id, b.name ?? null, b.area ?? null, b.description ?? null, b.description !== undefined, b.owner_id ?? null, b.owner_id !== undefined]);
    await activity(flow.product_id, user, `edited the flow ${b.name ?? flow.name}`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return { ok: true };
  });

  app.delete('/api/v2/flows/:fid', async (req, reply) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'admin');
    await q('DELETE FROM flows WHERE id = $1', [flow.id]);
    await activity(flow.product_id, user, `deleted the flow ${flow.name}`);
    changed(flow.product_id, 'flows');
    return reply.code(204).send();
  });

  /** Replace the funnel's steps: existing ids are kept (with their data), missing ones deleted, new ones added. */
  app.put('/api/v2/flows/:fid/steps', async (req) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    const b = parse(z.object({ steps: z.array(z.object({ id: id.optional(), name: z.string().trim().min(1).max(120), source_label: z.string().trim().max(200).nullable().optional() })).max(300), path_id: id.optional() }), req.body);
    const paths = await pathsOf(flow.id);
    // new steps join the path being edited (or the default path), so they do not disappear from view
    const target = paths.find((p) => p.id === b.path_id) ?? paths.find((p) => p.is_default) ?? null;
    const current = await stepsOf(flow.id);
    const keep = new Set(b.steps.map((s) => s.id).filter(Boolean));
    await pool.tx(async (t) => {
      for (const s of current) if (!keep.has(s.id)) await t.query('DELETE FROM flow_steps WHERE id = $1', [s.id]);
      for (const [i, s] of b.steps.entries()) {
        if (s.id && current.some((c) => c.id === s.id)) await t.query('UPDATE flow_steps SET position = $2, name = $3, source_label = $4 WHERE id = $1', [s.id, i, s.name, s.source_label || null]);
        else {
          const r = await t.query<{ id: string }>('INSERT INTO flow_steps (flow_id, position, name, source_label) VALUES ($1, $2, $3, $4) RETURNING id', [flow.id, i, s.name, s.source_label || null]);
          if (target) await t.query('INSERT INTO path_steps (path_id, step_id) VALUES ($1, $2)', [target.id, r.rows[0].id]);
        }
      }
    });
    await activity(flow.product_id, user, `changed the funnel steps of ${flow.name}`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return stepsOf(flow.id);
  });

  /* ---- funnel numbers: CSV (exported from Tableau or anywhere) ---- */

  app.post('/api/v2/flows/:fid/import/preview', async (req) => {
    await flowCtx(req, P(req).fid, 'editor');
    const b = parse(z.object({ csv: z.string().min(1) }), req.body);
    return previewCsv(b.csv);
  });

  const MappingSchema = z.union([
    z.object({ format: z.literal('long'), step: z.string(), value: z.string(), date: z.string().nullable().optional(), platform: z.string().nullable().optional(), segment: z.string().nullable().optional() }),
    z.object({ format: z.literal('wide'), steps: z.array(z.string()).min(1), date: z.string().nullable().optional(), platform: z.string().nullable().optional(), segment: z.string().nullable().optional() }),
  ]);
  const ImportOpts = { mapping: MappingSchema, date_format: z.enum(['auto', 'dmy', 'mdy']).default('auto'), create_steps: z.boolean().default(false) };

  app.post('/api/v2/flows/:fid/import', async (req) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    const b = parse(z.object({ csv: z.string().min(1), filename: z.string().max(200).optional(), ...ImportOpts }), req.body);
    let r;
    try { r = await importCsv(flow.id, b.csv, b.mapping as Mapping, { dateFormat: b.date_format, createSteps: b.create_steps }); }
    catch (e) { throw new HttpError(400, (e as Error).message); }
    await q('INSERT INTO imports (flow_id, source, label, rows, created_by) VALUES ($1, $2, $3, $4, $5)', [flow.id, 'csv', b.filename ?? null, r.saved, user.id]);
    await activity(flow.product_id, user, `imported funnel numbers into ${flow.name} (${r.days} days)`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return r;
  });

  app.delete('/api/v2/flows/:fid/metrics', async (req, reply) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    await q('DELETE FROM step_metrics WHERE step_id IN (SELECT id FROM flow_steps WHERE flow_id = $1)', [flow.id]);
    await activity(flow.product_id, user, `cleared the funnel numbers of ${flow.name}`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return reply.code(204).send();
  });

  /* ---- Tableau ---- */

  const tableauCfg = async (productId: string) => {
    const c = await one<{ server_url: string; site: string; token_name: string; token_secret: string; api_version: string }>('SELECT * FROM tableau_connections WHERE product_id = $1', [productId]);
    if (!c) throw new HttpError(400, 'Connect Tableau first (Settings → Tableau).');
    return c;
  };

  app.get('/api/v2/products/:pid/tableau', async (req) => {
    await requireProduct(req, P(req).pid);
    return (await one('SELECT server_url, site, token_name, api_version, updated_at FROM tableau_connections WHERE product_id = $1', [P(req).pid])) ?? null;
  });
  app.put('/api/v2/products/:pid/tableau', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    const b = parse(z.object({ server_url: z.string().url(), site: z.string().trim().max(200).default(''), token_name: z.string().trim().min(1), token_secret: z.string().min(1).optional(), api_version: z.string().regex(/^\d+\.\d+$/).default('3.21') }), req.body);
    const old = await one<{ token_secret: string }>('SELECT token_secret FROM tableau_connections WHERE product_id = $1', [P(req).pid]);
    const secret = b.token_secret ?? old?.token_secret;
    if (!secret) throw new HttpError(400, 'token_secret: required');
    const cfg = { ...b, token_secret: secret };
    const views = await listViews(cfg); // fails loudly if the token or URL is wrong
    await q(`INSERT INTO tableau_connections (product_id, server_url, site, token_name, token_secret, api_version, updated_at) VALUES ($1, $2, $3, $4, $5, $6, now())
             ON CONFLICT (product_id) DO UPDATE SET server_url = EXCLUDED.server_url, site = EXCLUDED.site, token_name = EXCLUDED.token_name, token_secret = EXCLUDED.token_secret, api_version = EXCLUDED.api_version, updated_at = now()`,
      [P(req).pid, cfg.server_url, cfg.site, cfg.token_name, cfg.token_secret, cfg.api_version]);
    await activity(P(req).pid, user, 'connected Tableau');
    return { ok: true, views: views.length };
  });
  app.delete('/api/v2/products/:pid/tableau', async (req, reply) => {
    const { user } = await requireProduct(req, P(req).pid, 'admin');
    await q('DELETE FROM tableau_connections WHERE product_id = $1', [P(req).pid]);
    await activity(P(req).pid, user, 'disconnected Tableau');
    return reply.code(204).send();
  });
  app.get('/api/v2/products/:pid/tableau/views', async (req) => {
    await requireProduct(req, P(req).pid, 'editor');
    return listViews(await tableauCfg(P(req).pid));
  });
  app.post('/api/v2/flows/:fid/tableau/preview', async (req) => {
    const { flow } = await flowCtx(req, P(req).fid, 'editor');
    const b = parse(z.object({ view_id: z.string().min(1) }), req.body);
    return previewCsv(await viewCsv(await tableauCfg(flow.product_id), b.view_id));
  });
  app.post('/api/v2/flows/:fid/tableau/sync', async (req) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    const saved = await one<{ tableau_view_id: string | null; tableau_mapping: { mapping: Mapping; date_format: 'auto' | 'dmy' | 'mdy'; view_name?: string } | null }>('SELECT tableau_view_id, tableau_mapping FROM flows WHERE id = $1', [flow.id]);
    const b = parse(z.object({ view_id: z.string().optional(), view_name: z.string().optional(), mapping: MappingSchema.optional(), date_format: ImportOpts.date_format, create_steps: ImportOpts.create_steps }), req.body ?? {});
    const viewId = b.view_id ?? saved?.tableau_view_id;
    const mapping = (b.mapping ?? saved?.tableau_mapping?.mapping) as Mapping | undefined;
    if (!viewId || !mapping) throw new HttpError(400, 'Choose a Tableau view and its columns first.');
    const csv = await viewCsv(await tableauCfg(flow.product_id), viewId);
    let r;
    try { r = await importCsv(flow.id, csv, mapping, { dateFormat: b.mapping ? b.date_format : saved?.tableau_mapping?.date_format ?? 'auto', createSteps: b.create_steps }); }
    catch (e) { throw new HttpError(400, (e as Error).message); }
    const viewName = b.view_name ?? saved?.tableau_mapping?.view_name ?? viewId;
    await q('UPDATE flows SET tableau_view_id = $2, tableau_mapping = $3 WHERE id = $1', [flow.id, viewId, { mapping, date_format: b.mapping ? b.date_format : saved?.tableau_mapping?.date_format ?? 'auto', view_name: viewName }]);
    await q('INSERT INTO imports (flow_id, source, label, rows, created_by) VALUES ($1, $2, $3, $4, $5)', [flow.id, 'tableau', viewName, r.saved, user.id]);
    await activity(flow.product_id, user, `synced ${flow.name} from Tableau (${r.days} days)`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return r;
  });

  /* ================= Steps ================= */

  app.get('/api/v2/steps/:sid', async (req) => {
    const { step, role } = await stepCtx(req, P(req).sid);
    const days = parse(Days, Q(req).days);
    const rp = await resolvePath(step.flow_id, Q(req).path);
    // a step that is not on the asked path is shown with the flow's full step list
    const onPath = rp.steps.some((s) => s.id === step.id);
    const steps = onPath ? rp.steps : rp.all;
    const path = onPath ? rp.path : null, seg = path?.segment ?? null;
    const i = steps.findIndex((s) => s.id === step.id);
    const next = steps[i + 1] ?? null, prev = steps[i - 1] ?? null;
    const fx = await flowFunnels(step.flow_id, days, steps, seg);
    const per = fx.funnels.map((f) => {
      const me = f.steps[i], nx = next ? f.steps[i + 1] : null;
      return { platform: f.platform, users: me?.users ?? 0, pct: me?.pct ?? 0, reached_from_prev: prev ? 100 - (me?.dropFromPrev ?? 0) : null, to_next: nx && me?.users ? Math.round((1000 * nx.users) / me.users) / 10 : null };
    });
    const screens = await q(`SELECT ${SCREEN_COLS} FROM step_screens WHERE step_id = $1 ORDER BY platform, position, updated_at`, [step.id]);
    const notes = await q(`SELECT n.*, u.name AS author FROM notes n LEFT JOIN users u ON u.id = n.created_by WHERE n.step_id = $1 AND n.status <> 'unlinked' ORDER BY n.status DESC, n.created_at DESC`, [step.id]);
    const ideas = await q<{ id: string; status: string; shipped_at: string | null }>('SELECT i.*, u.name AS author FROM ideas i LEFT JOIN users u ON u.id = i.created_by WHERE i.step_id = $1 ORDER BY i.created_at DESC', [step.id]);
    const measured = await Promise.all(ideas.map(async (h) => {
      if (h.status !== 'shipped' || !h.shipped_at || !next) return { ...h, measurement: null };
      const d = new Date(h.shipped_at).toISOString().slice(0, 10);
      const by_platform = await Promise.all(['all', 'android', 'ios', 'web'].map(async (p) => ({
        platform: p,
        before: await stepConversion(step.id, next.id, addDays(d, -14), addDays(d, -1), p, seg),
        after: await stepConversion(step.id, next.id, d, addDays(d, 13), p, seg),
      })));
      const days_after = Math.max(0, Math.min(14, Math.round((Date.now() - new Date(d).getTime()) / 864e5)));
      return { ...h, measurement: { window_days: 14, days_after, next: next.name, before: by_platform[0].before, after: by_platform[0].after, by_platform: by_platform.filter((x) => x.before || x.after) } };
    }));
    const flow = await one('SELECT id, name, product_id FROM flows WHERE id = $1', [step.flow_id]);
    const paths = rp.paths.filter((p) => p.step_ids.includes(step.id)).map((p) => ({ id: p.id, name: p.name }));
    return { step, role, flow, path: path ? { id: path.id, name: path.name, segment: path.segment } : null, paths, steps: steps.map((s) => ({ id: s.id, name: s.name })), index: i, next, per, from: fx.from, to: fx.to, screens, notes, ideas: measured };
  });

  app.patch('/api/v2/steps/:sid', async (req) => {
    const { step, user } = await stepCtx(req, P(req).sid, 'editor');
    const b = parse(z.object({ name: z.string().trim().min(1).max(120) }), req.body);
    await q('UPDATE flow_steps SET name = $2 WHERE id = $1', [step.id, b.name]);
    await activity(step.product_id, user, `renamed step ${step.name} to ${b.name}`, `/steps/${step.id}`);
    changed(step.product_id, `flow:${step.flow_id}`, user.id); changed(step.product_id, `step:${step.id}`, user.id);
    return { ok: true };
  });

  app.put('/api/v2/steps/:sid/screens/:platform', async (req) => {
    const { step, user } = await stepCtx(req, P(req).sid, 'editor');
    const platform = parse(Platform, P(req).platform);
    const b = parse(z.object({ image: z.string().optional(), figma_url: figmaUrl.nullable().optional(), title: z.string().trim().max(160).optional() }), req.body);
    const file = b.image ? saveImage(b.image) : null;
    // the main screen of a platform is the one with the lowest position
    const main = await one<{ id: string }>('SELECT id FROM step_screens WHERE step_id = $1 AND platform = $2 ORDER BY position, updated_at LIMIT 1', [step.id, platform]);
    if (main) await q(`UPDATE step_screens SET image_file = coalesce($2, image_file), figma_url = CASE WHEN $4 THEN $3 ELSE figma_url END,
                         title = coalesce($5, title), updated_at = now() WHERE id = $1`, [main.id, file, b.figma_url ?? null, b.figma_url !== undefined, b.title ?? null]);
    else await q('INSERT INTO step_screens (step_id, platform, image_file, figma_url, title, position) VALUES ($1, $2, $3, $4, $5, 0)', [step.id, platform, file, b.figma_url ?? null, b.title ?? null]);
    await activity(step.product_id, user, `${file ? 'uploaded a screen' : 'linked a Figma frame'} for ${step.name} (${platform})`, `/steps/${step.id}`);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id);
    return { ok: true };
  });
  /** Another screen of a step: an error state, a sheet, or the screen one path shows. */
  app.post('/api/v2/steps/:sid/screens', async (req) => {
    const { step, user } = await stepCtx(req, P(req).sid, 'editor');
    const b = parse(z.object({ platform: Platform, image: z.string().optional(), figma_url: figmaUrl.optional(), title: z.string().trim().min(1).max(160), path_id: id.nullable().optional() }), req.body);
    if (!b.image && !b.figma_url) throw new HttpError(400, 'Add an image or a Figma link.');
    if (b.path_id && !(await one('SELECT 1 FROM flow_paths WHERE id = $1 AND flow_id = $2', [b.path_id, step.flow_id]))) throw new HttpError(400, 'path_id: not a path of this flow');
    const file = b.image ? saveImage(b.image) : null;
    const pos = await one<{ n: number }>('SELECT coalesce(max(position) + 1, 0)::int AS n FROM step_screens WHERE step_id = $1 AND platform = $2', [step.id, b.platform]);
    const row = await one(`INSERT INTO step_screens (step_id, platform, image_file, figma_url, title, position, path_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${SCREEN_COLS}`,
      [step.id, b.platform, file, b.figma_url ?? null, b.title, pos!.n, b.path_id ?? null]);
    await activity(step.product_id, user, `added the screen “${b.title}” to ${step.name}`, `/steps/${step.id}`);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id);
    return row;
  });
  const screenCtx = async (req: FastifyRequest, screenId: string) => {
    const sc = await one<{ id: string; step_id: string }>('SELECT id, step_id FROM step_screens WHERE id = $1', [parse(id, screenId)]);
    if (!sc) throw new HttpError(404, 'Screen not found');
    return { sc, ...(await stepCtx(req, sc.step_id, 'editor')) };
  };
  app.patch('/api/v2/screens/:id', async (req) => {
    const { sc, step, user } = await screenCtx(req, P(req).id);
    const b = parse(z.object({ title: z.string().trim().max(160).nullable().optional(), path_id: id.nullable().optional(), position: z.number().int().min(0).max(1000).optional() }), req.body);
    await q(`UPDATE step_screens SET title = CASE WHEN $2 THEN $3 ELSE title END, path_id = CASE WHEN $4 THEN $5::uuid ELSE path_id END,
             position = coalesce($6, position), updated_at = now() WHERE id = $1`,
      [sc.id, b.title !== undefined, b.title ?? null, b.path_id !== undefined, b.path_id ?? null, b.position ?? null]);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id);
    return { ok: true };
  });
  app.delete('/api/v2/screens/:id', async (req, reply) => {
    const { sc, step, user } = await screenCtx(req, P(req).id);
    await q('DELETE FROM step_screens WHERE id = $1', [sc.id]);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id);
    return reply.code(204).send();
  });

  /* ---- Paths ---- */

  const PathIn = z.object({
    name: z.string().trim().min(1).max(120), description: z.string().trim().max(1000).nullable().optional(),
    segment: z.string().trim().max(200).nullable().optional(), step_ids: z.array(id).max(300).optional(), is_default: z.boolean().optional(),
  });
  async function savePathSteps(t: { query: (s: string, p?: unknown[]) => Promise<unknown> }, flowId: string, pathId: string, stepIds: string[]) {
    await t.query('DELETE FROM path_steps WHERE path_id = $1', [pathId]);
    if (stepIds.length) await t.query('INSERT INTO path_steps (path_id, step_id) SELECT $1, s.id FROM flow_steps s WHERE s.flow_id = $2 AND s.id = ANY($3::uuid[])', [pathId, flowId, stepIds]);
  }
  app.post('/api/v2/flows/:fid/paths', async (req) => {
    const { flow, user } = await flowCtx(req, P(req).fid, 'editor');
    const b = parse(PathIn, req.body);
    const existing = await pathsOf(flow.id);
    const stepIds = b.step_ids ?? (await stepsOf(flow.id)).map((s) => s.id);
    const isDefault = b.is_default ?? existing.length === 0;
    const row = await pool.tx(async (t) => {
      if (isDefault) await t.query('UPDATE flow_paths SET is_default = false WHERE flow_id = $1', [flow.id]);
      const r = await t.query<{ id: string }>('INSERT INTO flow_paths (flow_id, name, description, segment, position, is_default) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [flow.id, b.name, b.description ?? null, b.segment || null, existing.length, isDefault]);
      await savePathSteps(t, flow.id, r.rows[0].id, stepIds);
      return r.rows[0];
    });
    await activity(flow.product_id, user, `added the path ${b.name} to ${flow.name}`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return row;
  });
  const pathCtx = async (req: FastifyRequest, pathId: string) => {
    const p = await one<{ id: string; flow_id: string; name: string }>('SELECT id, flow_id, name FROM flow_paths WHERE id = $1', [parse(id, pathId)]);
    if (!p) throw new HttpError(404, 'Path not found');
    return { p, ...(await flowCtx(req, p.flow_id, 'editor')) };
  };
  app.patch('/api/v2/paths/:id', async (req) => {
    const { p, flow, user } = await pathCtx(req, P(req).id);
    const b = parse(PathIn.partial(), req.body);
    await pool.tx(async (t) => {
      if (b.is_default) await t.query('UPDATE flow_paths SET is_default = false WHERE flow_id = $1', [flow.id]);
      await t.query(`UPDATE flow_paths SET name = coalesce($2, name), description = CASE WHEN $3 THEN $4 ELSE description END,
                     segment = CASE WHEN $5 THEN $6 ELSE segment END, is_default = coalesce($7, is_default) WHERE id = $1`,
        [p.id, b.name ?? null, b.description !== undefined, b.description ?? null, b.segment !== undefined, b.segment || null, b.is_default ?? null]);
      if (b.step_ids) await savePathSteps(t, flow.id, p.id, b.step_ids);
    });
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return { ok: true };
  });
  app.delete('/api/v2/paths/:id', async (req, reply) => {
    const { p, flow, user } = await pathCtx(req, P(req).id);
    await q('DELETE FROM flow_paths WHERE id = $1', [p.id]);
    const left = await pathsOf(flow.id);
    if (left.length && !left.some((x) => x.is_default)) await q('UPDATE flow_paths SET is_default = true WHERE id = $1', [left[0].id]);
    await activity(flow.product_id, user, `removed the path ${p.name} from ${flow.name}`, `/flows/${flow.id}`);
    changed(flow.product_id, `flow:${flow.id}`, user.id); changed(flow.product_id, 'flows');
    return reply.code(204).send();
  });

  app.delete('/api/v2/steps/:sid/screens/:platform', async (req, reply) => {
    const { step, user } = await stepCtx(req, P(req).sid, 'editor');
    await q('DELETE FROM step_screens WHERE step_id = $1 AND platform = $2', [step.id, parse(Platform, P(req).platform)]);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id);
    return reply.code(204).send();
  });

  /* ================= Research notes ================= */

  const NoteIn = z.object({ text: z.string().trim().min(3).max(4000), kind: z.enum(['user', 'market']).default('user'), source_type: z.string().max(40).default('other'), source_label: z.string().max(200).optional(), step_id: id.nullable().optional() });

  app.get('/api/v2/products/:pid/notes', async (req) => {
    await requireProduct(req, P(req).pid);
    return q(`SELECT n.*, s.name AS step_name, f.name AS flow_name, f.id AS flow_id, u.name AS author
              FROM notes n LEFT JOIN flow_steps s ON s.id = n.step_id LEFT JOIN flows f ON f.id = s.flow_id LEFT JOIN users u ON u.id = n.created_by
              WHERE n.product_id = $1 ORDER BY n.created_at DESC`, [P(req).pid]);
  });

  async function addNote(productId: string, user: User, n: z.infer<typeof NoteIn>) {
    let stepId = n.step_id ?? null, status = stepId ? 'confirmed' : 'unlinked', reason: string | null = null;
    if (stepId && !(await one('SELECT 1 FROM flow_steps s JOIN flows f ON f.id = s.flow_id WHERE s.id = $1 AND f.product_id = $2', [stepId, productId]))) throw new HttpError(400, 'step_id: not in this product');
    if (!stepId) {
      const s = await suggestStep(productId, n.text);
      if (s) { stepId = s.id; status = 'suggested'; reason = `mentions “${s.matched.join('”, “')}”`; }
    }
    return one('INSERT INTO notes (product_id, step_id, kind, source_type, source_label, text, status, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',
      [productId, stepId, n.kind, n.source_type, n.source_label ?? null, n.text, status, reason, user.id]);
  }

  app.post('/api/v2/products/:pid/notes', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'editor');
    const note = await addNote(P(req).pid, user, parse(NoteIn, req.body));
    await activity(P(req).pid, user, 'added a research note', '/research');
    changed(P(req).pid, 'notes', user.id);
    return note;
  });

  app.post('/api/v2/products/:pid/notes/import', async (req) => {
    const { user } = await requireProduct(req, P(req).pid, 'editor');
    const b = parse(z.object({ csv: z.string().min(1) }), req.body);
    const rows = parseCsv(b.csv.replace(/^﻿/, ''));
    let imported = 0, suggested = 0; const skipped: number[] = [];
    for (const [i, r] of rows.entries()) {
      const text = (r.text ?? r.note ?? r.quote ?? r.insight ?? '').trim();
      if (text.length < 3) { skipped.push(i + 2); continue; }
      const st = (r.source_type ?? '').trim();
      const n = await addNote(P(req).pid, user, { text, kind: ['competitor', 'report'].includes(st) ? 'market' : 'user', source_type: st || 'other', source_label: r.source_label || r.source || undefined });
      imported++; if ((n as { status: string }).status === 'suggested') suggested++;
    }
    await activity(P(req).pid, user, `imported ${imported} research notes`, '/research');
    changed(P(req).pid, 'notes', user.id);
    return { imported, suggested, skipped_lines: skipped };
  });

  app.patch('/api/v2/notes/:nid', async (req) => {
    const n = await one<{ id: string; product_id: string; step_id: string | null }>('SELECT id, product_id, step_id FROM notes WHERE id = $1', [parse(id, P(req).nid)]);
    if (!n) throw new HttpError(404, 'Note not found');
    const { user } = await requireProduct(req, n.product_id, 'editor');
    const b = parse(z.object({ step_id: id.nullable().optional(), status: z.enum(['confirmed', 'unlinked']).optional() }), req.body);
    const stepId = b.step_id === undefined ? n.step_id : b.step_id;
    const status = !stepId ? 'unlinked' : b.status ?? 'confirmed';
    await q('UPDATE notes SET step_id = $2, status = $3 WHERE id = $1', [n.id, stepId, status]);
    changed(n.product_id, 'notes', user.id);
    for (const s of new Set([n.step_id, stepId])) if (s) changed(n.product_id, `step:${s}`, user.id);
    return { ok: true };
  });
  app.delete('/api/v2/notes/:nid', async (req, reply) => {
    const n = await one<{ id: string; product_id: string; step_id: string | null }>('SELECT id, product_id, step_id FROM notes WHERE id = $1', [parse(id, P(req).nid)]);
    if (!n) throw new HttpError(404, 'Note not found');
    const { user } = await requireProduct(req, n.product_id, 'editor');
    await q('DELETE FROM notes WHERE id = $1', [n.id]);
    changed(n.product_id, 'notes', user.id); if (n.step_id) changed(n.product_id, `step:${n.step_id}`, user.id);
    return reply.code(204).send();
  });

  /* ================= Ideas (hypotheses) ================= */

  app.post('/api/v2/steps/:sid/ideas', async (req) => {
    const { step, user } = await stepCtx(req, P(req).sid, 'editor');
    const b = parse(z.object({ statement: z.string().trim().min(5).max(2000), expected: z.string().max(300).optional(), figma_url: figmaUrl.optional() }), req.body);
    const h = await one('INSERT INTO ideas (step_id, statement, expected, figma_url, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *', [step.id, b.statement, b.expected ?? null, b.figma_url ?? null, user.id]);
    await activity(step.product_id, user, `added an idea on ${step.name}`, `/steps/${step.id}`);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id); changed(step.product_id, 'flows');
    return h;
  });
  app.patch('/api/v2/ideas/:iid', async (req) => {
    const h = await one<{ id: string; step_id: string; status: string; shipped_at: string | null }>('SELECT * FROM ideas WHERE id = $1', [parse(id, P(req).iid)]);
    if (!h) throw new HttpError(404, 'Idea not found');
    const { step, user } = await stepCtx(req, h.step_id, 'editor');
    const b = parse(z.object({ status: z.enum(['idea', 'designing', 'shipped']).optional(), shipped_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), figma_url: figmaUrl.nullable().optional(), statement: z.string().trim().min(5).max(2000).optional(), expected: z.string().max(300).nullable().optional() }), req.body);
    const status = b.status ?? h.status;
    const shippedAt = status === 'shipped' ? (b.shipped_at ?? h.shipped_at ?? new Date().toISOString()) : null;
    await q(`UPDATE ideas SET status = $2, shipped_at = $3, figma_url = CASE WHEN $5 THEN $4 ELSE figma_url END, statement = coalesce($6, statement),
             expected = CASE WHEN $8 THEN $7 ELSE expected END WHERE id = $1`,
      [h.id, status, shippedAt, b.figma_url ?? null, b.figma_url !== undefined, b.statement ?? null, b.expected ?? null, b.expected !== undefined]);
    if (b.status && b.status !== h.status) await activity(step.product_id, user, `moved an idea on ${step.name} to ${b.status}`, `/steps/${step.id}`);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, `flow:${step.flow_id}`, user.id); changed(step.product_id, 'flows');
    return { ok: true };
  });
  app.delete('/api/v2/ideas/:iid', async (req, reply) => {
    const h = await one<{ id: string; step_id: string }>('SELECT id, step_id FROM ideas WHERE id = $1', [parse(id, P(req).iid)]);
    if (!h) throw new HttpError(404, 'Idea not found');
    const { step, user } = await stepCtx(req, h.step_id, 'editor');
    await q('DELETE FROM ideas WHERE id = $1', [h.id]);
    changed(step.product_id, `step:${step.id}`, user.id); changed(step.product_id, 'flows');
    return reply.code(204).send();
  });

  /* ================= Comments, activity, notifications ================= */

  async function targetProduct(type: string, targetId: string) {
    const r = type === 'flow'
      ? await one<{ product_id: string; label: string; link: string }>(`SELECT product_id, name AS label, '/flows/' || id AS link FROM flows WHERE id = $1`, [targetId])
      : await one<{ product_id: string; label: string; link: string }>(`SELECT f.product_id, s.name AS label, '/steps/' || s.id AS link FROM flow_steps s JOIN flows f ON f.id = s.flow_id WHERE s.id = $1`, [targetId]);
    if (!r) throw new HttpError(404, 'Not found');
    return r;
  }

  app.get('/api/v2/comments', async (req) => {
    const type = parse(z.enum(['flow', 'step']), Q(req).target_type), tid = parse(id, Q(req).target_id);
    const t = await targetProduct(type, tid);
    await requireProduct(req, t.product_id);
    return q(`SELECT c.*, u.name AS author FROM comments c LEFT JOIN users u ON u.id = c.author_id WHERE c.target_type = $1 AND c.target_id = $2 ORDER BY c.created_at`, [type, tid]);
  });

  app.post('/api/v2/comments', async (req) => {
    const b = parse(z.object({ target_type: z.enum(['flow', 'step']), target_id: id, parent_id: id.optional(), body: z.string().trim().min(1).max(4000), mentions: z.array(id).max(20).default([]) }), req.body);
    const t = await targetProduct(b.target_type, b.target_id);
    const { user } = await requireProduct(req, t.product_id, 'viewer'); // viewers may comment
    const c = await one<{ id: string }>('INSERT INTO comments (product_id, target_type, target_id, parent_id, body, author_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
      [t.product_id, b.target_type, b.target_id, b.parent_id ?? null, b.body, user.id]);
    const notify = new Set(b.mentions.filter((m) => m !== user.id));
    if (b.parent_id) {
      const thread = await q<{ author_id: string }>('SELECT DISTINCT author_id FROM comments WHERE (id = $1 OR parent_id = $1) AND author_id IS NOT NULL', [b.parent_id]);
      for (const r of thread) if (r.author_id !== user.id) notify.add(r.author_id);
    }
    for (const uid of notify) {
      if (!(await productRole(uid, t.product_id))) continue;
      const mentioned = b.mentions.includes(uid);
      await q('INSERT INTO notifications (user_id, product_id, text, link) VALUES ($1, $2, $3, $4)',
        [uid, t.product_id, `${user.name} ${mentioned ? 'mentioned you' : 'replied'} on ${t.label}: “${b.body.slice(0, 120)}”`, t.link]);
    }
    await activity(t.product_id, user, `commented on ${t.label}`, t.link);
    changed(t.product_id, `comments:${b.target_id}`, user.id); changed(t.product_id, 'notifications');
    return c;
  });

  app.patch('/api/v2/comments/:cid', async (req) => {
    const c = await one<{ id: string; product_id: string; target_id: string; author_id: string }>('SELECT * FROM comments WHERE id = $1', [parse(id, P(req).cid)]);
    if (!c) throw new HttpError(404, 'Comment not found');
    const { user, role } = await requireProduct(req, c.product_id, 'viewer');
    const b = parse(z.object({ resolved: z.boolean().optional(), body: z.string().trim().min(1).max(4000).optional() }), req.body);
    if (b.body !== undefined && c.author_id !== user.id) throw new HttpError(403, 'Only the author can edit a comment.');
    if (b.resolved !== undefined && role === 'viewer' && c.author_id !== user.id) throw new HttpError(403, 'Viewers can resolve only their own threads.');
    await q(`UPDATE comments SET body = coalesce($2, body), resolved_at = CASE WHEN $4 THEN (CASE WHEN $3 THEN now() ELSE NULL END) ELSE resolved_at END WHERE id = $1`,
      [c.id, b.body ?? null, !!b.resolved, b.resolved !== undefined]);
    changed(c.product_id, `comments:${c.target_id}`, user.id);
    return { ok: true };
  });
  app.delete('/api/v2/comments/:cid', async (req, reply) => {
    const c = await one<{ id: string; product_id: string; target_id: string; author_id: string }>('SELECT * FROM comments WHERE id = $1', [parse(id, P(req).cid)]);
    if (!c) throw new HttpError(404, 'Comment not found');
    const { user, role } = await requireProduct(req, c.product_id, 'viewer');
    if (c.author_id !== user.id && role !== 'admin') throw new HttpError(403, 'Only the author or an admin can delete a comment.');
    await q('DELETE FROM comments WHERE id = $1', [c.id]);
    changed(c.product_id, `comments:${c.target_id}`, user.id);
    return reply.code(204).send();
  });

  app.get('/api/v2/products/:pid/activity', async (req) => {
    await requireProduct(req, P(req).pid);
    return q('SELECT a.*, u.name AS actor FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.product_id = $1 ORDER BY a.created_at DESC LIMIT 200', [P(req).pid]);
  });

  app.get('/api/v2/notifications', async (req) => {
    const user = await requireUser(req);
    return q('SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50', [user.id]);
  });
  app.post('/api/v2/notifications/read', async (req) => {
    const user = await requireUser(req);
    await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [user.id]);
    return { ok: true };
  });

  // keep orgRole referenced for future org-level routes
  void orgRole;
}

export type { FastifyReply };
