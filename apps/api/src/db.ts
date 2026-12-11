/**
 * Database access. Two drivers behind one small interface:
 *  - DATABASE_URL set   → a real Postgres server (production, Docker).
 *  - DATABASE_URL unset → PGlite: Postgres compiled to WebAssembly, running inside this
 *    process and saving to apps/api/data/pgdata. Nothing to install; good for local use.
 */
import './env.ts';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

type Row = Record<string, unknown>;
export interface Result<T> { rows: T[]; rowCount: number }
export interface Queryable { query<T extends object = Row>(sql: string, params?: unknown[]): Promise<Result<T>> }
interface Driver extends Queryable {
  kind: 'postgres' | 'pglite';
  exec(sql: string): Promise<void>;                       // several statements, no parameters
  tx<T>(fn: (t: Queryable) => Promise<T>): Promise<T>;     // one transaction
  end(): Promise<void>;
}

function postgresDriver(url: string): Driver {
  const p = new pg.Pool({ connectionString: url, max: 10 });
  return {
    kind: 'postgres',
    query: async <T extends object>(sql: string, params: unknown[] = []) => {
      const r = await p.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    exec: async (sql) => { await p.query(sql); },
    tx: async (fn) => {
      const c = await p.connect();
      try {
        await c.query('BEGIN');
        const out = await fn({ query: async <T extends object>(s: string, a: unknown[] = []) => { const r = await c.query(s, a); return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 }; } });
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    end: () => p.end(),
  };
}

function pgliteDriver(): Driver {
  const dir = process.env.PGLITE_DIR ?? fileURLToPath(new URL('../data/pgdata', import.meta.url));
  type PG = import('@electric-sql/pglite').PGlite;
  let dbp: Promise<PG> | null = null;
  const db = () => (dbp ??= (async () => {
    mkdirSync(dir, { recursive: true });
    const { PGlite } = await import('@electric-sql/pglite');
    const d = new PGlite(dir);
    await d.waitReady;
    return d;
  })());
  // PGlite is a single connection: run one thing at a time so transactions never interleave.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
  const wrap = (q: { query: PG['query'] }): Queryable => ({
    query: async <T extends object>(sql: string, params: unknown[] = []) => {
      const r = await q.query<T>(sql, params);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    },
  });
  return {
    kind: 'pglite',
    query: (sql, params) => serial(async () => wrap(await db()).query(sql, params)),
    exec: (sql) => serial(async () => { await (await db()).exec(sql); }),
    tx: (fn) => serial(async () => (await db()).transaction((t) => fn(wrap(t)))),
    end: () => serial(async () => { if (dbp) await (await dbp).close(); }),
  };
}

export const pool: Driver = process.env.DATABASE_URL ? postgresDriver(process.env.DATABASE_URL) : pgliteDriver();

export async function q<T extends object = Row>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query<T>(sql, params)).rows;
}

export async function one<T extends object = Row>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(sql, params))[0];
}
