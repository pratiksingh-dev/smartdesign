import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { one, q } from './db.ts';

export interface User { id: string; email: string; name: string }
export type ProductRole = 'admin' | 'editor' | 'viewer';
const RANK: Record<ProductRole, number> = { viewer: 1, editor: 2, admin: 3 };
const COOKIE = 'sd_session';
const SESSION_DAYS = 30;

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 32).toString('hex')}`;
}
export function checkPassword(pw: string, stored: string): boolean {
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const a = scryptSync(pw, Buffer.from(salt, 'hex'), 32), b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieValue(req: FastifyRequest, name: string): string | null {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export async function startSession(reply: FastifyReply, userId: string) {
  const token = randomBytes(32).toString('base64url');
  await q(`INSERT INTO auth_sessions (token, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`, [token, userId, SESSION_DAYS]);
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  reply.header('set-cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`);
}
export async function endSession(req: FastifyRequest, reply: FastifyReply) {
  const t = cookieValue(req, COOKIE);
  if (t) await q('DELETE FROM auth_sessions WHERE token = $1', [t]);
  reply.header('set-cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export async function currentUser(req: FastifyRequest): Promise<User | null> {
  const t = cookieValue(req, COOKIE);
  if (!t) return null;
  return (await one<User>(
    `SELECT u.id, u.email, u.name FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1 AND s.expires_at > now()`, [t])) ?? null;
}

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

export async function requireUser(req: FastifyRequest): Promise<User> {
  const u = await currentUser(req);
  if (!u) throw new HttpError(401, 'Please log in');
  return u;
}

/** The user's role on a product: org owners and admins are admins everywhere. */
export async function productRole(userId: string, productId: string): Promise<ProductRole | null> {
  const r = await one<{ org_role: string | null; role: string | null }>(
    `SELECT om.role AS org_role, pm.role
     FROM products p
     LEFT JOIN org_members om ON om.org_id = p.org_id AND om.user_id = $1
     LEFT JOIN product_members pm ON pm.product_id = p.id AND pm.user_id = $1
     WHERE p.id = $2`, [userId, productId]);
  if (!r || !r.org_role) return null;
  if (r.org_role === 'owner' || r.org_role === 'admin') return 'admin';
  return (r.role as ProductRole) ?? null;
}

/** Throws 403 (or 404 when the product is invisible to the user) unless the user has at least `min`. */
export async function requireProduct(req: FastifyRequest, productId: string, min: ProductRole = 'viewer') {
  const user = await requireUser(req);
  const role = await productRole(user.id, productId);
  if (!role) throw new HttpError(404, 'Not found');
  if (RANK[role] < RANK[min]) throw new HttpError(403, `This needs the ${min} role; you are a ${role}.`);
  return { user, role };
}

export async function orgRole(userId: string, orgId: string) {
  return (await one<{ role: string }>('SELECT role FROM org_members WHERE org_id = $1 AND user_id = $2', [orgId, userId]))?.role ?? null;
}
