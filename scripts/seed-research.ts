/** Adds sample research and a checkout funnel to the demo project. Run after `npm run simulate`. */
import { readFile } from 'node:fs/promises';

const API = process.env.PUBLIC_API_URL ?? 'http://localhost:8787';
const projects = (await (await fetch(`${API}/api/v1/projects`)).json()) as { id: string; public_key: string }[];
const project = projects.find((p) => p.public_key === 'pk_demo_shop');
if (!project) throw new Error('demo project not found: run the API once so it creates it');

const csv = await readFile(new URL('./sample-research.csv', import.meta.url), 'utf8');
const imp = await fetch(`${API}/api/v1/projects/${project.id}/insights/import`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: csv });
console.log('research import:', await imp.json());

const existing = (await (await fetch(`${API}/api/v1/projects/${project.id}/funnels`)).json()) as { name: string }[];
if (!existing.some((f) => f.name === 'Checkout')) {
  const f = await fetch(`${API}/api/v1/projects/${project.id}/funnels`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Checkout', steps: ['/cart', '/checkout/address', '/checkout/payment', '/order/confirmed'] }),
  });
  console.log('funnel:', f.status);
}
