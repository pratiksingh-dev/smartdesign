/**
 * The common event contract. Every SDK (web now, mobile later) sends this shape,
 * and the ingestion API accepts nothing else. Bump SCHEMA_VERSION on breaking changes.
 */
export const SCHEMA_VERSION = 1;

export type Device = 'mobile' | 'tablet' | 'desktop';

export type EventType =
  | 'screen_view'   // a page or screen was shown
  | 'screen_leave'  // the user left it: carries duration and max scroll depth
  | 'click'
  | 'rage_click'    // 3+ clicks in under 700 ms on the same spot
  | 'dead_click'    // a click on something that did nothing (reserved, not emitted yet)
  | 'error'         // uncaught JS error
  | 'custom';       // JourneyMapper.track(name, props)

export interface ElementInfo {
  tag: string;
  selector: string;      // short CSS path, e.g. "form#pay > button.apply"
  text?: string;         // visible label of buttons and links only, max 60 chars
}

export interface JourneyEvent {
  event_id: string;      // uuid, used to drop duplicates
  session_id: string;
  seq: number;           // per-session order
  type: EventType;
  ts: string;            // ISO time on the client
  url: string;           // path + query, never the full origin of a third party
  screen_key?: string;   // set when the app calls JourneyMapper.screen()
  title?: string;
  device: Device;
  viewport: { w: number; h: number };
  doc?: { w: number; h: number };
  // click / rage_click
  x?: number;            // 0..1 of document width
  y?: number;            // 0..1 of document height
  element?: ElementInfo;
  count?: number;        // rage_click: number of clicks
  // screen_leave
  duration_ms?: number;
  max_scroll?: number;   // 0..1 of document height seen
  // custom / error
  name?: string;
  props?: Record<string, string | number | boolean | null>;
}

export interface IngestBatch {
  project_key: string;
  schema_version: number;
  sdk_version: string;
  events: JourneyEvent[];
}
