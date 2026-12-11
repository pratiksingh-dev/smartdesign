import { useEffect, useRef, useState } from 'react';
import { Icon } from '../ui';

export type Overlay = 'clicks' | 'rage' | 'scroll' | 'off';
interface Props {
  src: string | null;
  device: 'mobile' | 'desktop';
  clicks: { x: number; y: number; rage: boolean }[];
  mode: Overlay;
  scroll: { depth: number; pct: number }[];
}

// Intensity ramp, cool → hot. Matches the legend in the workspace (.legend .ramp).
const RAMP: [number, [number, number, number]][] = [[0, [110, 139, 255]], [0.45, [245, 184, 61]], [1, [229, 72, 77]]];
function rampAt(a: number): [number, number, number] {
  for (let i = 1; i < RAMP.length; i++) {
    const [p1, c1] = RAMP[i], [p0, c0] = RAMP[i - 1];
    if (a <= p1) { const t = (a - p0) / (p1 - p0); return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * t)) as [number, number, number]; }
  }
  return RAMP[RAMP.length - 1][1];
}

/**
 * Screenshot with an overlay. Click positions arrive as fractions of the document's
 * width and height, so they scale onto a screenshot taken at the same device width.
 */
export default function Heatmap({ src, device, clicks, mode, scroll }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
    const el = img.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [src]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !size || !size.w || !size.h) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr; c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);

    if (mode === 'scroll') {
      // Shade each band by how many people never saw it.
      const marks = [{ depth: 0, pct: 100 }, ...scroll].sort((a, b) => a.depth - b.depth);
      for (let i = 0; i < marks.length; i++) {
        const top = marks[i].depth * size.h, bottom = (marks[i + 1]?.depth ?? 1) * size.h;
        ctx.fillStyle = `rgba(14,17,22,${((100 - marks[i].pct) / 100) * 0.6})`;
        ctx.fillRect(0, top, size.w, bottom - top);
      }
      return;
    }
    if (mode !== 'clicks' && mode !== 'rage') return;
    const pts = mode === 'rage' ? clicks.filter((p) => p.rage) : clicks;
    const r = Math.max(14, size.w / 15);
    const tmp = document.createElement('canvas');
    tmp.width = size.w; tmp.height = size.h;
    const t = tmp.getContext('2d')!;
    for (const p of pts) {
      const g = t.createRadialGradient(p.x * size.w, p.y * size.h, 0, p.x * size.w, p.y * size.h, r);
      g.addColorStop(0, `rgba(0,0,0,${mode === 'rage' ? 0.55 : 0.2})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      t.fillStyle = g;
      t.fillRect(p.x * size.w - r, p.y * size.h - r, r * 2, r * 2);
    }
    const data = t.getImageData(0, 0, size.w, size.h);
    for (let i = 0; i < data.data.length; i += 4) {
      const a = data.data[i + 3] / 255;
      if (!a) continue;
      const [R, G, B] = rampAt(Math.min(1, a * 1.15));
      data.data[i] = R; data.data[i + 1] = G; data.data[i + 2] = B;
      data.data[i + 3] = Math.min(215, 50 + a * 230);
    }
    ctx.putImageData(data, 0, 0);
  }, [size, clicks, mode, scroll]);

  if (!src || broken) return (
    <div className="empty-art" style={{ width: '100%' }}>
      <Icon name={device === 'mobile' ? 'phone' : 'desktop'} size={32} />
      <b>No screenshot yet</b>
      <span className="sm">SmartDesign takes one automatically within a minute of the first visit. You can also press “Retake”.</span>
    </div>
  );
  return (
    <div className={`viewer ${device}`}>
      <img ref={img} src={src} alt={`Screenshot of the screen on ${device}`} onError={() => setBroken(true)}
        onLoad={(e) => setSize({ w: e.currentTarget.clientWidth, h: e.currentTarget.clientHeight })} />
      <canvas ref={canvas} aria-hidden="true" />
      {mode === 'scroll' && scroll.map((s) => (
        <div key={s.depth} className="scrollmark" style={{ top: `${Math.min(s.depth, 0.985) * 100}%` }}>
          <span>{s.pct}% see this</span>
        </div>
      ))}
    </div>
  );
}
