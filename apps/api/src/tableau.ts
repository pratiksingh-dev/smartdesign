/**
 * Minimal Tableau REST API client: sign in with a personal access token, list views,
 * download a view's data as CSV. Read-only. Docs: Tableau REST API, "Authentication" and
 * "Views" methods (Sign In, Query Views for Site, Query View Data).
 */
export interface TableauConfig { server_url: string; site: string; token_name: string; token_secret: string; api_version: string }

class TableauError extends Error {}

async function call(url: string, init: RequestInit) {
  let res: Response;
  try { res = await fetch(url, init); } catch (e) { throw new TableauError(`Could not reach Tableau at ${new URL(url).host}: ${(e as Error).message}`); }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const detail = text.match(/"detail"\s*:\s*"([^"]+)"/)?.[1] ?? text.slice(0, 200);
    throw new TableauError(`Tableau answered ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  return res;
}

export async function withTableau<T>(cfg: TableauConfig, fn: (api: { base: string; siteId: string; headers: Record<string, string> }) => Promise<T>): Promise<T> {
  const base = `${cfg.server_url.replace(/\/+$/, '')}/api/${cfg.api_version}`;
  const res = await call(`${base}/auth/signin`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ credentials: { personalAccessTokenName: cfg.token_name, personalAccessTokenSecret: cfg.token_secret, site: { contentUrl: cfg.site } } }),
  });
  const body = (await res.json()) as { credentials: { token: string; site: { id: string } } };
  const headers = { 'x-tableau-auth': body.credentials.token, accept: 'application/json' };
  try {
    return await fn({ base, siteId: body.credentials.site.id, headers });
  } finally {
    fetch(`${base}/auth/signout`, { method: 'POST', headers }).catch(() => {});
  }
}

export interface TableauView { id: string; name: string; workbook: string | null }

export function listViews(cfg: TableauConfig): Promise<TableauView[]> {
  return withTableau(cfg, async ({ base, siteId, headers }) => {
    const out: TableauView[] = [];
    for (let page = 1; page <= 10; page++) {
      const res = await call(`${base}/sites/${siteId}/views?pageSize=200&pageNumber=${page}&fields=_default_,workbook.name`, { headers });
      const b = (await res.json()) as { views?: { view?: { id: string; name: string; workbook?: { name?: string } }[] }; pagination?: { totalAvailable: string } };
      for (const v of b.views?.view ?? []) out.push({ id: v.id, name: v.name, workbook: v.workbook?.name ?? null });
      if (out.length >= Number(b.pagination?.totalAvailable ?? 0)) break;
    }
    return out.sort((a, b) => `${a.workbook} ${a.name}`.localeCompare(`${b.workbook} ${b.name}`));
  });
}

export function viewCsv(cfg: TableauConfig, viewId: string): Promise<string> {
  return withTableau(cfg, async ({ base, siteId, headers }) => {
    const res = await call(`${base}/sites/${siteId}/views/${encodeURIComponent(viewId)}/data?maxAge=1`, { headers: { ...headers, accept: 'text/csv' } });
    return res.text();
  });
}

export { TableauError };
