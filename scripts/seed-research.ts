/** Adds sample research and a checkout funnel to the demo project. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export async function seedResearch(api: string, log = console.log) {
  const projects = (await (await fetch(`${api}/api/v1/projects`)).json()) as { id: string; public_key: string }[];
  const project = projects.find((p) => p.public_key === 'pk_demo_shop');
  if (!project) throw new Error('demo project not found: start the API once so it creates it');

  const existing = (await (await fetch(`${api}/api/v1/projects/${project.id}/insights`)).json()) as unknown[];
  if (!existing.length) {
    const csv = await readFile(new URL('./sample-research.csv', import.meta.url), 'utf8');
    const imp = await fetch(`${api}/api/v1/projects/${project.id}/insights/import`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv });
    const r = (await imp.json()) as { imported: number; suggested: number };
    log(`added ${r.imported} sample research notes (${r.suggested} matched to screens)`);
  }
  const funnels = (await (await fetch(`${api}/api/v1/projects/${project.id}/funnels`)).json()) as { name: string }[];
  if (!funnels.some((f) => f.name === 'Checkout')) {
    await fetch(`${api}/api/v1/projects/${project.id}/funnels`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Checkout', steps: ['/cart', '/checkout/address', '/checkout/payment', '/order/confirmed'] }),
    });
    log('added the Checkout funnel');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  seedResearch(process.env.PUBLIC_API_URL ?? 'http://localhost:8787').catch((e) => { console.error(e.message); process.exit(1); });
}
