import type { FunnelStep } from '../api';

/** Bars from 100% down; the share lost on the highlighted step is drawn in orange on the next row. */
export default function FunnelBars({ steps, nameOf, highlight }: { steps: FunnelStep[]; nameOf: (k: string) => string; highlight?: string }) {
  if (!steps.length || !steps[0].sessions) return <p className="muted">No sessions entered this funnel in the selected period.</p>;
  return (
    <div className="fun">
      {steps.map((s, i) => {
        const prev = i > 0 ? steps[i - 1].pct : s.pct;
        const lostHere = i > 0 && steps[i - 1].key === highlight;
        return [
          <div key={s.key + 'n'} className={s.key === highlight ? 'me' : ''}>{nameOf(s.key)}</div>,
          <div key={s.key + 'b'} className="track" title={`${s.sessions} sessions`}>
            <i style={{ width: `${s.pct}%` }} />
            {lostHere && <b style={{ width: `${prev - s.pct}%` }} />}
          </div>,
          <div key={s.key + 'p'} style={{ textAlign: 'right' }} className={s.key === highlight ? 'me' : ''}>{s.pct}%</div>,
        ];
      })}
    </div>
  );
}
