import type { FastifyReply } from 'fastify';

/**
 * Live updates over server-sent events, one channel per product.
 * Every change is broadcast as {type:'change', scope} so open pages refetch what they show;
 * presence says who is looking at which flow or step.
 */
interface Client { id: string; userId: string; name: string; where: string; seen: number; reply: FastifyReply }
const channels = new Map<string, Map<string, Client>>();

function send(c: Client, data: unknown) {
  try { c.reply.raw.write(`data: ${JSON.stringify(data)}\n\n`); } catch { /* closed */ }
}

export function presence(productId: string) {
  const ch = channels.get(productId);
  const byUser = new Map<string, { id: string; name: string; where: string[] }>();
  for (const c of ch?.values() ?? []) {
    const p = byUser.get(c.userId) ?? { id: c.userId, name: c.name, where: [] };
    if (c.where && !p.where.includes(c.where)) p.where.push(c.where);
    byUser.set(c.userId, p);
  }
  return [...byUser.values()];
}

function broadcastPresence(productId: string) {
  const users = presence(productId);
  for (const c of channels.get(productId)?.values() ?? []) send(c, { type: 'presence', users });
}

export function subscribe(productId: string, clientId: string, user: { id: string; name: string }, reply: FastifyReply) {
  reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  reply.raw.write('retry: 3000\n\n');
  const ch = channels.get(productId) ?? new Map<string, Client>();
  channels.set(productId, ch);
  const c: Client = { id: clientId, userId: user.id, name: user.name, where: '', seen: Date.now(), reply };
  ch.set(clientId, c);
  broadcastPresence(productId);
  const ping = setInterval(() => { try { reply.raw.write(': ping\n\n'); } catch { /* closed */ } }, 20000);
  reply.raw.on('close', () => {
    clearInterval(ping);
    ch.delete(clientId);
    broadcastPresence(productId);
  });
}

export function setWhere(productId: string, clientId: string, where: string) {
  const c = channels.get(productId)?.get(clientId);
  if (!c) return false;
  if (c.where !== where) { c.where = where; broadcastPresence(productId); }
  return true;
}

/** Tell every open page of this product that something under `scope` changed (e.g. "flow:<id>"). */
export function changed(productId: string, scope: string, by?: string) {
  for (const c of channels.get(productId)?.values() ?? []) send(c, { type: 'change', scope, by });
}
