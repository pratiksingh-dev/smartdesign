import { q, one } from './db.ts';
import { computeFunnel } from './rules.ts';

export type DeviceFilter = 'all' | 'mobile' | 'desktop' | 'tablet';
const devSql = (d: DeviceFilter, col = 'device', idx = 3) => (d === 'all' ? `($${idx}::text IS NULL OR TRUE)` : `${col} = $${idx}`);
const devParam = (d: DeviceFilter) => (d === 'all' ? null : d);

/** Every screen with traffic, exits and frustration, worst exit rate first. */
export async function listScreens(projectId: string, days: number) {
  return q(
    `WITH win AS (SELECT * FROM events WHERE project_id = $1 AND ts > now() - make_interval(days => $2)),
     views AS (SELECT screen_id, count(*)::int AS views, count(DISTINCT session_id)::int AS sessions FROM win WHERE type = 'screen_view' GROUP BY 1),
     last AS (SELECT DISTINCT ON (session_id) session_id, screen_id FROM win WHERE type = 'screen_view' ORDER BY session_id, seq DESC),
     exits AS (SELECT screen_id, count(*)::int AS exits FROM last GROUP BY 1),
     rage AS (SELECT screen_id, count(*)::int AS rage FROM win WHERE type = 'rage_click' GROUP BY 1),
     dur AS (SELECT screen_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY (payload->>'duration_ms')::int) AS median_ms,
                    avg((payload->>'max_scroll')::float) AS avg_scroll
             FROM win WHERE type = 'screen_leave' GROUP BY 1),
     ins AS (SELECT screen_id, count(*) FILTER (WHERE link_status = 'confirmed')::int AS insights,
                    count(*) FILTER (WHERE link_status = 'suggested')::int AS suggested
             FROM insights WHERE project_id = $1 AND screen_id IS NOT NULL GROUP BY 1)
     SELECT s.id, s.screen_key, s.name, s.screenshot_mobile, s.screenshot_desktop, s.screenshot_at,
            COALESCE(v.views, 0) AS views, COALESCE(v.sessions, 0) AS sessions, COALESCE(x.exits, 0) AS exits,
            CASE WHEN COALESCE(v.sessions, 0) = 0 THEN 0 ELSE round(100.0 * COALESCE(x.exits, 0) / v.sessions, 1)::float END AS exit_rate,
            COALESCE(r.rage, 0) AS rage_clicks, round(d.median_ms)::int AS median_ms, round(d.avg_scroll::numeric, 3)::float AS avg_scroll,
            COALESCE(i.insights, 0) AS insights, COALESCE(i.suggested, 0) AS suggested
     FROM screens s
     LEFT JOIN views v ON v.screen_id = s.id LEFT JOIN exits x ON x.screen_id = s.id
     LEFT JOIN rage r ON r.screen_id = s.id LEFT JOIN dur d ON d.screen_id = s.id LEFT JOIN ins i ON i.screen_id = s.id
     WHERE s.project_id = $1
     ORDER BY COALESCE(v.sessions, 0) = 0, exit_rate DESC, views DESC`,
    [projectId, days],
  );
}

/** Behaviour on one screen: the numbers, scroll reach, click points and the elements behind them. */
export async function screenBehaviour(screenId: string, days: number, device: DeviceFilter) {
  const p = [screenId, days, devParam(device)];
  const base = `screen_id = $1 AND ts > now() - make_interval(days => $2) AND ${devSql(device)}`;
  const [totals] = await q<{ views: number; sessions: number }>(
    `SELECT count(*)::int AS views, count(DISTINCT session_id)::int AS sessions FROM events WHERE ${base} AND type = 'screen_view'`, p);
  const exitRow = await one<{ exits: number }>(
    `SELECT count(*)::int AS exits FROM (
       SELECT DISTINCT ON (e.session_id) e.session_id, e.screen_id FROM events e
       JOIN (SELECT DISTINCT session_id FROM events WHERE ${base} AND type = 'screen_view') s USING (session_id)
       WHERE e.type = 'screen_view' ORDER BY e.session_id, e.seq DESC) l WHERE l.screen_id = $1`, p);
  const leave = await one<{ median_ms: number | null; n: number }>(
    `SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY (payload->>'duration_ms')::int))::int AS median_ms, count(*)::int AS n
     FROM events WHERE ${base} AND type = 'screen_leave'`, p);
  const scroll = await q<{ depth: number; pct: number }>(
    `SELECT d.depth, CASE WHEN count(e.*) = 0 THEN 0 ELSE round(100.0 * count(*) FILTER (WHERE (e.payload->>'max_scroll')::float >= d.depth) / count(e.*), 1)::float END AS pct
     FROM (VALUES (0.25::float), (0.5), (0.75), (0.95)) AS d(depth)
     LEFT JOIN events e ON e.screen_id = $1 AND e.type = 'screen_leave' AND e.ts > now() - make_interval(days => $2) AND ${devSql(device, 'e.device')}
     GROUP BY d.depth ORDER BY d.depth`, p);
  const clicks = await q<{ x: number; y: number; rage: boolean; device: string }>(
    `SELECT (payload->>'x')::float AS x, (payload->>'y')::float AS y, type = 'rage_click' AS rage, device
     FROM events WHERE ${base} AND type IN ('click', 'rage_click') AND payload ? 'x'
     ORDER BY ts DESC LIMIT 3000`, p);
  const elements = await q<{ selector: string; text: string | null; clicks: number; rage: number }>(
    `SELECT payload->'element'->>'selector' AS selector, max(payload->'element'->>'text') AS text,
            count(*) FILTER (WHERE type = 'click')::int AS clicks, count(*) FILTER (WHERE type = 'rage_click')::int AS rage
     FROM events WHERE ${base} AND type IN ('click', 'rage_click') AND payload ? 'element'
     GROUP BY 1 ORDER BY rage DESC, clicks DESC LIMIT 12`, p);
  const devices = await q<{ device: string; sessions: number; exits: number }>(
    `WITH seen AS (SELECT DISTINCT session_id, device FROM events WHERE screen_id = $1 AND type = 'screen_view' AND ts > now() - make_interval(days => $2)),
          last AS (SELECT DISTINCT ON (e.session_id) e.session_id, e.screen_id FROM events e JOIN seen USING (session_id) WHERE e.type = 'screen_view' ORDER BY e.session_id, e.seq DESC)
     SELECT seen.device, count(*)::int AS sessions, count(*) FILTER (WHERE last.screen_id = $1)::int AS exits
     FROM seen JOIN last USING (session_id) GROUP BY 1 ORDER BY 2 DESC`, [screenId, days]);
  const errors = await one<{ n: number }>(`SELECT count(*)::int AS n FROM events WHERE ${base} AND type = 'error'`, p);
  const sessions = totals?.sessions ?? 0;
  const exits = exitRow?.exits ?? 0;
  return {
    views: totals?.views ?? 0,
    sessions,
    exits,
    exit_rate: sessions ? Math.round((1000 * exits) / sessions) / 10 : 0,
    median_ms: leave?.median_ms ?? null,
    rage_clicks: clicks.filter((c) => c.rage).length,
    errors: errors?.n ?? 0,
    scroll_reach: scroll,
    clicks,
    elements,
    devices: devices.map((d) => ({ ...d, exit_rate: d.sessions ? Math.round((1000 * d.exits) / d.sessions) / 10 : 0 })),
  };
}

/** Ordered visits per session, for funnels. */
export async function funnelResult(projectId: string, steps: string[], days: number, device: DeviceFilter) {
  const rows = await q<{ session_id: string; screen_key: string }>(
    `SELECT e.session_id, s.screen_key FROM events e JOIN screens s ON s.id = e.screen_id
     WHERE e.project_id = $1 AND e.type = 'screen_view' AND e.ts > now() - make_interval(days => $2)
       AND ${devSql(device, 'e.device')} AND s.screen_key = ANY($4)
     ORDER BY e.session_id, e.seq`,
    [projectId, days, devParam(device), steps],
  );
  const paths = new Map<string, string[]>();
  for (const r of rows) paths.set(r.session_id, [...(paths.get(r.session_id) ?? []), r.screen_key]);
  return computeFunnel([...paths.values()], steps);
}

/** Exit rate on a screen between two times: used to measure a shipped change. */
export async function exitRateBetween(screenId: string, from: Date, to: Date) {
  const r = await one<{ sessions: number; exits: number }>(
    `WITH seen AS (SELECT DISTINCT session_id FROM events WHERE screen_id = $1 AND type = 'screen_view' AND ts >= $2 AND ts < $3),
          last AS (SELECT DISTINCT ON (e.session_id) e.session_id, e.screen_id FROM events e JOIN seen USING (session_id) WHERE e.type = 'screen_view' ORDER BY e.session_id, e.seq DESC)
     SELECT (SELECT count(*) FROM seen)::int AS sessions, count(*) FILTER (WHERE screen_id = $1)::int AS exits FROM last`,
    [screenId, from, to],
  );
  const sessions = r?.sessions ?? 0;
  return { sessions, exits: r?.exits ?? 0, exit_rate: sessions ? Math.round((1000 * (r!.exits)) / sessions) / 10 : null };
}
