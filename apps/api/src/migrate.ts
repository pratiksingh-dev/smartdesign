import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool, one } from './db.ts';

const dir = fileURLToPath(new URL('../migrations/', import.meta.url));

export async function migrate() {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT now())');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (await one('SELECT 1 FROM schema_migrations WHERE name = $1', [f])) continue;
    const sql = await readFile(dir + f, 'utf8');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      await c.query('COMMIT');
      console.log('applied', f);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
  // A demo project so a fresh install works end to end.
  if (!(await one('SELECT 1 FROM projects WHERE public_key = $1', ['pk_demo_shop']))) {
    const w = await one<{ id: string }>("INSERT INTO workspaces (name) VALUES ('My agency') RETURNING id");
    const c = await one<{ id: string }>("INSERT INTO clients (workspace_id, name) VALUES ($1, 'Demo client') RETURNING id", [w!.id]);
    await pool.query("INSERT INTO projects (client_id, name, public_key) VALUES ($1, 'Demo shop', 'pk_demo_shop')", [c!.id]);
    console.log('created demo project with key pk_demo_shop');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
