/** Calls the SmartDesign API on the same origin (Vite proxies /api in development). */
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Cannot reach the SmartDesign server. Is it still running?');
  }
  if (r.status === 204) return undefined as T;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && !path.endsWith('/login')) onUnauthorized?.();
    throw new ApiError(r.status, (data as { error?: string }).error ?? `Request failed (${r.status})`);
  }
  return data as T;
}
export const api = {
  get: <T>(p: string) => req<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => req<T>('POST', p, b),
  put: <T>(p: string, b: unknown = {}) => req<T>('PUT', p, b),
  patch: <T>(p: string, b: unknown = {}) => req<T>('PATCH', p, b),
  del: <T = void>(p: string) => req<T>('DELETE', p),
};

/* ---------- shared types ---------- */
export type Role = 'admin' | 'editor' | 'viewer';
export type Platform = 'android' | 'ios' | 'web';
export interface User { id: string; email: string; name: string }
export interface Product { id: string; name: string; platforms: Platform[]; role: Role }
export interface Me { user: User; org: { id: string; name: string; role: 'owner' | 'admin' | 'member' } | null; products: Product[]; unread: number }
export interface FunnelStep { id: string; name: string; users: number; pct: number; dropFromPrev: number }
export interface Funnel { platform: 'all' | Platform; steps: FunnelStep[]; conversion: number }
export interface Screen { id: string; step_id?: string; platform: Platform; image_file: string | null; figma_url: string | null; title: string | null; position: number; path_id: string | null; updated_at: string }
export interface Path { id: string; name: string; description: string | null; segment: string | null; position: number; is_default: boolean; step_ids: string[] }
export interface FlowSummary {
  id: string; name: string; area: string; description: string | null; owner_name: string | null; notes: number; ideas: number; comments: number;
  steps: { id: string; name: string; image: string | null }[]; conversion: number | null; previous: number | null; started: number;
  worst: { step_id: string; name: string; users: number; next: string; drop: number; platform: Platform | null } | null; has_data: boolean; to: string | null; paths: number; path: { id: string; name: string } | null;
}
export interface FlowDetail {
  flow: { id: string; product_id: string; name: string; area: string; description: string | null; owner_id: string | null; owner_name: string | null; tableau_view_id: string | null; tableau_mapping: { view_name?: string } | null };
  role: Role; all_steps: { id: string; name: string; position: number; source_label: string | null }[]; paths: Path[]; path: string | null; segments: string[];
  steps: { id: string; name: string; position: number; source_label: string | null; screens: Screen[]; notes?: number; ideas?: number; comments?: number }[];
  anchor: string | null; from: string | null; to: string | null; platforms: Platform[]; funnels: Funnel[]; previous: Funnel | null;
  trend: { day: string; first: number; last: number; conversion: number | null }[];
  imports: { source: string; label: string | null; rows: number; created_at: string; by: string | null }[];
  shipped: { id: string; statement: string; shipped_at: string; step: string }[];
}
export interface Note {
  id: string; product_id: string; step_id: string | null; kind: 'user' | 'market'; source_type: string; source_label: string | null; text: string;
  status: 'unlinked' | 'suggested' | 'confirmed'; reason: string | null; created_at: string; step_name?: string | null; flow_name?: string | null; flow_id?: string | null; author?: string | null;
}
export interface Rate { users: number; next: number; rate: number }
export interface Idea {
  id: string; step_id: string; statement: string; expected: string | null; figma_url: string | null; status: 'idea' | 'designing' | 'shipped'; shipped_at: string | null; created_at: string; author: string | null;
  measurement: null | { window_days: number; days_after: number; next: string; before: Rate | null; after: Rate | null; by_platform: { platform: string; before: Rate | null; after: Rate | null }[] };
}
export interface StepDetail {
  step: { id: string; flow_id: string; name: string; position: number; product_id: string; flow_name: string };
  role: Role; flow: { id: string; name: string; product_id: string }; path: { id: string; name: string; segment: string | null } | null; paths: { id: string; name: string }[]; steps: { id: string; name: string }[]; index: number; next: { id: string; name: string } | null;
  per: { platform: 'all' | Platform; users: number; pct: number; reached_from_prev: number | null; to_next: number | null }[];
  from: string | null; to: string | null; screens: Screen[]; notes: Note[]; ideas: Idea[];
}
export interface Comment { id: string; target_type: 'flow' | 'step'; target_id: string; parent_id: string | null; body: string; author_id: string; author: string | null; resolved_at: string | null; created_at: string }
export interface Member { id: string; name: string; email: string; org_role: string; role: Role }
export interface Activity { id: string; summary: string; link: string | null; created_at: string; actor: string | null; actor_id: string | null }
export interface Notification { id: string; product_id: string | null; text: string; link: string | null; read_at: string | null; created_at: string }
export interface CsvPreview { headers: string[]; sample: Record<string, string>[]; total: number; guess: Mapping }
export type Mapping =
  | { format: 'long'; step: string; value: string; date?: string | null; platform?: string | null; segment?: string | null }
  | { format: 'wide'; steps: string[]; date?: string | null; platform?: string | null; segment?: string | null };
export interface ImportResult { rows: number; saved: number; days: number; from: string; to: string; platforms: string[]; segments?: string[]; unmatched: string[]; skipped_dates: number }

export const can = (role: Role | undefined, min: Role) => ({ viewer: 0, editor: 1, admin: 2 }[role ?? 'viewer'] >= { viewer: 0, editor: 1, admin: 2 }[min]);
