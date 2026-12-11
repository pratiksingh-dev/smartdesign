import { useEffect, useRef, useState, type ReactNode } from 'react';

/* ---------- icons (24px grid, 1.75 stroke) ---------- */
const paths: Record<string, ReactNode> = {
  screens: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  funnel: <path d="M3 4h18l-7 8.5V19l-4 2v-8.5L3 4z" />,
  research: <><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5z" /><path d="M4 19a2 2 0 0 1 2-2h12" /><path d="M9 8h5M9 11h3" /></>,
  code: <><path d="m8 7-5 5 5 5" /><path d="m16 7 5 5-5 5" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  right: <path d="m9 6 6 6-6 6" />,
  arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
  back: <><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></>,
  phone: <><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></>,
  desktop: <><rect x="2.5" y="4" width="19" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  alert: <><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17.5v.01" /></>,
  click: <><path d="m9 9 11 4-5 1.5L13.5 20 9 9z" /><path d="M6 3v2M3 6h2M4 4l1.5 1.5M12 4l-1 1.5" /></>,
  scroll: <><rect x="7" y="2.5" width="10" height="19" rx="5" /><path d="M12 7v4" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></>,
  exit: <><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /><path d="M10 16l-4-4 4-4M6 12h10" /></>,
  bug: <><rect x="7" y="7" width="10" height="13" rx="5" /><path d="M12 7V4M4 12h3M17 12h3M5 18l2.5-1.5M19 18l-2.5-1.5M5 6l2.5 2M19 6l-2.5 2" /></>,
  quote: <path d="M7 7h4v4c0 3-1.5 5-4 6M15 7h4v4c0 3-1.5 5-4 6" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 3 2.5 15 0 18M12 3c-2.5 3-2.5 15 0 18" /></>,
  figma: <><path d="M9 3h3v6H9a3 3 0 0 1 0-6z" /><path d="M12 3h3a3 3 0 0 1 0 6h-3V3z" /><path d="M9 9h3v6H9a3 3 0 0 1 0-6z" /><circle cx="15" cy="12" r="3" /><path d="M9 15h3v3a3 3 0 1 1-3-3z" /></>,
  bulb: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  ext: <><path d="M14 4h6v6" /><path d="M20 4 10 14" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  upload: <><path d="M12 15V4" /><path d="m7 9 5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></>,
  sparkle: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />,
  trash: <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></>,
  flag: <><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></>,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  flows: <><circle cx="5" cy="6" r="2.5" /><circle cx="19" cy="6" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="M7.5 6h9M6.3 8.2l4.4 7.6M17.7 8.2l-4.4 7.6" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 16l4-4-4-4M14 12H4" /></>,
  chat: <path d="M4 5h16v11H9l-5 4V5z" />,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M9 4v16" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="m13.5 6.5 4 4" /></>,
  dots: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
};
export function Icon({ name, size = 16, className }: { name: keyof typeof paths | string; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs><linearGradient id="sdg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#6366F1" /><stop offset="1" stopColor="#4338CA" /></linearGradient></defs>
      <rect width="32" height="32" rx="9" fill="url(#sdg)" />
      <rect x="10" y="6.5" width="12" height="19" rx="3" fill="none" stroke="#fff" strokeWidth="2" />
      <circle cx="19.5" cy="17.5" r="5" fill="#FF8A65" stroke="#4F46E5" strokeWidth="2" />
      <path d="M13 11h6M13 14h3.5" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- severity: exit rate → status (always shown with a label) ---------- */
export type Sev = 'crit' | 'warn' | 'good';
export const sevOf = (rate: number): Sev => (rate >= 30 ? 'crit' : rate >= 15 ? 'warn' : 'good');
export const SEV_LABEL: Record<Sev, string> = { crit: 'High drop-off', warn: 'Watch', good: 'Healthy' };
export const SEV_COLOR: Record<Sev, string> = { crit: 'var(--crit)', warn: '#E89B2C', good: '#3FB46B' };

export function RangePicker({ days, setDays }: { days: number; setDays: (d: number) => void }) {
  return (
    <div className="seg" role="group" aria-label="Date range">
      {[7, 30, 90].map((d) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} days</button>)}
    </div>
  );
}

export function SelectBox({ value, onChange, children, label }: { value: string; onChange: (v: string) => void; children: ReactNode; label: string }) {
  return (
    <div className="selectwrap">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
      <Icon name="chevron" size={14} />
    </div>
  );
}

/** Tiny global toast: call toast('Saved'). */
let push: ((m: string) => void) | null = null;
export const toast = (m: string) => push?.(m);
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    push = (m) => { setMsg(m); clearTimeout(t); t = setTimeout(() => setMsg(null), 2600); };
    return () => { push = null; clearTimeout(t); };
  }, []);
  return msg ? <div className="toast" role="status"><Icon name="check" size={15} />{msg}</div> : null;
}

export const SOURCE_ICON: Record<string, string> = {
  interview: 'users', survey: 'research', usability_test: 'target', review: 'quote', support_ticket: 'alert', competitor: 'globe', report: 'globe', other: 'quote',
};

export const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

/** Older notes stored the reason as "matched words: a, b". */
export const fmtReason = (r: string | null) => (!r ? '' : r.startsWith('matched words:') ? `mentions “${r.slice(14).trim().split(/,\s*/).join('”, “')}”` : r);

/* ---------- platforms ---------- */
export const PLATFORM_LABEL: Record<string, string> = { all: 'All platforms', android: 'Android', ios: 'iOS', web: 'Web' };
export const PLATFORM_ICON: Record<string, string> = { all: 'globe', android: 'phone', ios: 'phone', web: 'desktop' };
export const PLATFORM_COLOR: Record<string, string> = { all: '#4F46E5', android: '#2F9E6B', ios: '#3B6FD9', web: '#B5562A' };

/* ---------- people ---------- */
const HUES = [234, 160, 18, 280, 200, 330, 45, 110];
const hue = (id: string) => HUES[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
export function Avatar({ id, name, size = 28, ring }: { id: string; name: string; size?: number; ring?: boolean }) {
  const h = hue(id);
  return (
    <span className={`av${ring ? ' ring' : ''}`} title={name} style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${h} 70% 92%)`, color: `hsl(${h} 55% 32%)`, borderColor: ring ? `hsl(${h} 65% 50%)` : undefined }}>
      {initials(name)}
    </span>
  );
}
export function Avatars({ people, size = 28, max = 5 }: { people: { id: string; name: string }[]; size?: number; max?: number }) {
  if (!people.length) return null;
  return (
    <span className="avs" aria-label={`Here now: ${people.map((p) => p.name).join(', ')}`}>
      {people.slice(0, max).map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={size} ring />)}
      {people.length > max && <span className="av more" style={{ width: size, height: size }}>+{people.length - max}</span>}
    </span>
  );
}

/* ---------- time ---------- */
export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
export const fmtDay = (d: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
export const fmtNum = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}k` : n.toLocaleString());

/* ---------- modal ---------- */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not(.x)')?.focus();
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal card${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="card-h"><h2>{title}</h2><button className="btn ghost s x" onClick={onClose} aria-label="Close"><Icon name="x" /></button></div>
        <div className="card-b">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return <div className="empty-art"><Icon name={icon} size={28} /><b>{title}</b>{children && <div className="t2 sm" style={{ maxWidth: 440 }}>{children}</div>}</div>;
}

export const readFile = (f: File, as: 'text' | 'dataUrl') => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error);
  if (as === 'text') r.readAsText(f); else r.readAsDataURL(f);
});
