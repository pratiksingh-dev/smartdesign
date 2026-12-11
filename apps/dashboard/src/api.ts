export const API = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8787';

async function req<T>(method: string, path: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  const res = await fetch(API + path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': contentType },
    body: body === undefined ? undefined : contentType === 'application/json' ? JSON.stringify(body) : (body as string),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}
export const api = {
  get: <T,>(p: string) => req<T>('GET', p),
  post: <T,>(p: string, b: unknown) => req<T>('POST', p, b),
  patch: <T,>(p: string, b: unknown) => req<T>('PATCH', p, b),
  del: (p: string) => req<void>('DELETE', p),
  csv: <T,>(p: string, text: string) => req<T>('POST', p, text, 'text/csv'),
};

export const shot = (file: string | null, at: string | null) => (file ? `${API}/screenshots/${file}?v=${at ? new Date(at).getTime() : 0}` : null);

// ------- types returned by the API -------
export interface Project { id: string; name: string; public_key: string; client_name: string; sessions: number; last_event_at: string | null }
export interface ScreenRow {
  id: string; screen_key: string; name: string; screenshot_mobile: string | null; screenshot_desktop: string | null; screenshot_at: string | null;
  views: number; sessions: number; exits: number; exit_rate: number; rage_clicks: number; median_ms: number | null; avg_scroll: number | null; insights: number; suggested: number;
}
export interface FunnelStep { key: string; sessions: number; pct: number; dropFromPrev: number }
export interface Funnel { id: string; name: string; steps: string[]; result: FunnelStep[] }
export interface Insight {
  id: string; kind: 'user' | 'market'; source_type: string; source_label: string | null; text: string;
  screen_id: string | null; screen_name?: string | null; link_status: 'unlinked' | 'suggested' | 'confirmed'; link_reason: string | null; created_at: string;
}
export interface Design { id: string; label: string; figma_url: string; created_at: string }
export interface Rate { sessions: number; exits: number; exit_rate: number | null }
export interface Hypothesis {
  id: string; statement: string; expected: string | null; design_id: string | null; status: 'idea' | 'designing' | 'shipped';
  shipped_at: string | null; created_at: string; measurement: { window_days: number; before: Rate; after: Rate } | null;
}
export interface Behaviour {
  views: number; sessions: number; exits: number; exit_rate: number; median_ms: number | null; rage_clicks: number; errors: number;
  scroll_reach: { depth: number; pct: number }[];
  clicks: { x: number; y: number; rage: boolean; device: string }[];
  elements: { selector: string; text: string | null; clicks: number; rage: number }[];
  devices: { device: string; sessions: number; exits: number; exit_rate: number }[];
}
export interface ScreenDetail {
  screen: { id: string; project_id: string; screen_key: string; name: string; sample_url: string | null; sample_origin: string | null;
    screenshot_mobile: string | null; screenshot_desktop: string | null; screenshot_at: string | null; screenshot_meta: Record<string, { w: number; h: number }> };
  behaviour: Behaviour; funnels: Funnel[]; insights: Insight[]; designs: Design[]; hypotheses: Hypothesis[];
}

export const SOURCE_LABELS: Record<string, string> = {
  interview: 'Interview', survey: 'Survey', usability_test: 'Usability test', review: 'App review',
  support_ticket: 'Support ticket', competitor: 'Competitor', report: 'Market report', other: 'Other',
};
export const fmtMs = (ms: number | null) => (ms == null ? '–' : ms < 60000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60000).toFixed(1)} min`);
