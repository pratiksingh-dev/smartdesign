import { useState } from 'react';
import type { FunnelStep } from '../api';
import { Icon } from '../ui';

/**
 * Horizontal funnel: one bar per step, width = share of people who started.
 * The share lost after the highlighted step is hatched on the next row.
 */
export default function FunnelBars({ steps, nameOf, highlight, showDrops = true }: { steps: FunnelStep[]; nameOf: (k: string) => string; highlight?: string; showDrops?: boolean }) {
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(null);
  if (!steps.length || !steps[0].sessions) return <p className="t2 sm">No sessions entered this funnel in the selected period.</p>;
  const worst = steps.slice(1).reduce((a, s, i) => (s.dropFromPrev > (a?.s.dropFromPrev ?? -1) ? { s, i: i + 1 } : a), null as null | { s: FunnelStep; i: number });
  return (
    <div className="fn" onMouseLeave={() => setTip(null)}>
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1] : null;
        const lost = prev ? prev.pct - s.pct : 0;
        const markLoss = prev && (highlight ? prev.key === highlight : worst?.i === i);
        return (
          <div key={s.key} style={{ display: 'contents' }}>
            {showDrops && markLoss && lost > 0 && (
              <div className="fn-row" style={{ marginBottom: -4 }}>
                <span />
                <span className="fn-drop"><Icon name="exit" size={13} />{s.dropFromPrev}% drop from {nameOf(prev!.key)}</span>
              </div>
            )}
            <div className={`fn-row ${s.key === highlight ? 'me' : ''}`}>
              <span className="lbl" title={s.key}>{nameOf(s.key)}</span>
              <div
                className="track"
                onMouseMove={(e) => setTip({ x: e.clientX + 12, y: e.clientY + 12, text: `${nameOf(s.key)}: ${s.sessions.toLocaleString()} sessions (${s.pct}% of start)${prev ? `, ${s.dropFromPrev}% lost from previous step` : ''}` })}
                onMouseLeave={() => setTip(null)}
              >
                <i style={{ width: `${Math.max(s.pct, 0.5)}%` }} />
                {markLoss && lost > 0 && <b style={{ width: `${lost}%` }} />}
              </div>
              <span className="val"><b>{s.pct}%</b><span>{s.sessions.toLocaleString()}</span></span>
            </div>
          </div>
        );
      })}
      {tip && <div className="tip" style={{ left: tip.x, top: tip.y }}>{tip.text}</div>}
    </div>
  );
}
