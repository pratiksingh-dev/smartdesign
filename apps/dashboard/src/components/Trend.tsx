import { useEffect, useRef, useState } from 'react';
import { fmtDay } from '../ui';

/** Daily conversion line with markers for shipped ideas. Measures its container so text stays crisp. */
export default function Trend({ points, markers }: { points: { day: string; conversion: number | null; first: number }[]; markers: { day: string; label: string }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, e.contentRect.width)));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const pts = points.filter((p) => p.conversion !== null) as { day: string; conversion: number; first: number }[];
  if (pts.length < 2) return <p className="t3 sm">Not enough days of data for a trend yet.</p>;

  const H = 200, L = 40, R = 12, T = 14, B = 26;
  const vals = pts.map((p) => p.conversion);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(2, (hi - lo) * 0.25); lo = Math.max(0, Math.floor((lo - pad) / 5) * 5); hi = Math.min(100, Math.ceil((hi + pad) / 5) * 5);
  const x = (i: number) => L + (i * (w - L - R)) / (pts.length - 1);
  const y = (v: number) => T + ((hi - v) * (H - T - B)) / (hi - lo || 1);
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => Math.round(v));
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.conversion).toFixed(1)}`).join('');
  const area = `${line}L${x(pts.length - 1)},${H - B}L${x(0)},${H - B}Z`;
  const idxOf = (day: string) => pts.findIndex((p) => p.day >= day);
  const every = Math.ceil(pts.length / Math.max(2, Math.floor(w / 90)));
  const h = hover !== null ? pts[hover] : null;

  return (
    <div ref={ref} className="trend" onMouseLeave={() => setHover(null)}>
      <svg width={w} height={H} role="img" aria-label={`Daily conversion from ${pts[0].conversion}% on ${fmtDay(pts[0].day)} to ${pts.at(-1)!.conversion}% on ${fmtDay(pts.at(-1)!.day)}`}
        onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - L) / (w - L - R)) * (pts.length - 1)); setHover(Math.max(0, Math.min(pts.length - 1, i))); }}>
        {ticks.map((t) => <g key={t}><line x1={L} x2={w - R} y1={y(t)} y2={y(t)} stroke="var(--border)" /><text x={L - 8} y={y(t) + 4} textAnchor="end" className="ax">{t}%</text></g>)}
        {pts.map((p, i) => (i % every === 0 ? <text key={p.day} x={x(i)} y={H - 6} textAnchor="middle" className="ax">{fmtDay(p.day)}</text> : null))}
        <path d={area} fill="var(--brand)" opacity={0.08} />
        <path d={line} fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinejoin="round" />
        {markers.map((m, k) => {
          const i = idxOf(m.day); if (i < 0) return null;
          return <g key={k}><line x1={x(i)} x2={x(i)} y1={T} y2={H - B} stroke="var(--good)" strokeDasharray="4 3" strokeWidth={1.5} /><circle cx={x(i)} cy={T} r={5} fill="var(--good)"><title>Shipped {fmtDay(m.day)}: {m.label}</title></circle></g>;
        })}
        {h && hover !== null && <g><line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--text-3)" /><circle cx={x(hover)} cy={y(h.conversion)} r={4} fill="#fff" stroke="var(--brand)" strokeWidth={2} /></g>}
      </svg>
      {h && hover !== null && (
        <div className="trend-tip" style={{ left: Math.min(w - 170, Math.max(0, x(hover) - 80)) }}>
          <b>{h.conversion}%</b> on {fmtDay(h.day)} · {h.first.toLocaleString()} started
          {markers.filter((m) => m.day === h.day).map((m, k) => <div key={k} className="good">Shipped: {m.label.slice(0, 80)}</div>)}
        </div>
      )}
    </div>
  );
}
