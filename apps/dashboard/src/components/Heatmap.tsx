import { useEffect, useRef, useState } from 'react';

interface Props {
  src: string | null;
  device: 'mobile' | 'desktop';
  clicks: { x: number; y: number; rage: boolean }[];
  mode: 'clicks' | 'rage' | 'scroll' | 'off';
  scroll: { depth: number; pct: number }[];
}

/**
 * Screenshot with an overlay. Click positions arrive as fractions of the document's
 * width and height, so they scale onto a screenshot taken at the same device width.
 */
export default function Heatmap({ src, device, clicks, mode, scroll }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = img.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [src]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !size) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = size.w * dpr; c.height = size.h * dpr;
    const ctx = c.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.w, size.h);
    if (mode !== 'clicks' && mode !== 'rage') return;
    const pts = mode === 'rage' ? clicks.filter((p) => p.rage) : clicks;
    const r = Math.max(14, size.w / 16);
    // Pass 1: accumulate intensity in alpha. Pass 2: colour it.
    const tmp = document.createElement('canvas');
    tmp.width = size.w; tmp.height = size.h;
    const t = tmp.getContext('2d')!;
    for (const p of pts) {
      const g = t.createRadialGradient(p.x * size.w, p.y * size.h, 0, p.x * size.w, p.y * size.h, r);
      g.addColorStop(0, `rgba(0,0,0,${mode === 'rage' ? 0.5 : 0.18})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      t.fillStyle = g;
      t.fillRect(p.x * size.w - r, p.y * size.h - r, r * 2, r * 2);
    }
    const data = t.getImageData(0, 0, size.w, size.h);
    for (let i = 0; i < data.data.length; i += 4) {
      const a = data.data[i + 3] / 255;
      if (!a) continue;
      // blue → orange → red ramp
      const [R, G, B] = a < 0.35 ? [47, 91, 234] : a < 0.7 ? [232, 140, 12] : [200, 30, 30];
      data.data[i] = R; data.data[i + 1] = G; data.data[i + 2] = B;
      data.data[i + 3] = Math.min(220, 60 + a * 220);
    }
    ctx.putImageData(data, 0, 0);
  }, [size, clicks, mode]);

  if (!src) return <div className="viewer empty">Screenshot is being captured. Refresh in a minute.</div>;
  return (
    <div className="viewport">
      <div className={`viewer ${device}`}>
        <img ref={img} src={src} alt={`Screenshot, ${device}`} onLoad={(e) => setSize({ w: e.currentTarget.clientWidth, h: e.currentTarget.clientHeight })} />
        <canvas ref={canvas} aria-hidden="true" />
        {mode === 'scroll' && scroll.map((s) => (
          <div key={s.depth} className="scrollmark" style={{ top: `${Math.min(s.depth, 0.99) * 100}%` }}>
            <span>{s.pct}% reach here</span>
          </div>
        ))}
      </div>
    </div>
  );
}
