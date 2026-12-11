import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, fmtMs, shot, type Funnel, type ScreenRow } from '../api';
import { useProject } from '../App';
import FunnelBars from '../components/FunnelBars';

export default function Overview() {
  const { project, days } = useProject();
  const [screens, setScreens] = useState<ScreenRow[] | null>(null);
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const nav = useNavigate();

  useEffect(() => {
    if (!project) return;
    setScreens(null);
    api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens);
    api.get<Funnel[]>(`/api/v1/projects/${project.id}/funnels?days=${days}`).then(setFunnels);
  }, [project?.id, days]);

  if (!screens) return <main className="page"><p className="muted">Loading screens…</p></main>;
  // Leaving after a confirmation page is success, not drop-off. (A per-screen "goal" setting comes later.)
  const isGoal = (s: ScreenRow) => /confirm|thank|success|complete/i.test(s.screen_key);
  const sorted = [...screens].sort((a, b) => Number(isGoal(a)) - Number(isGoal(b)));
  const live = screens.filter((s) => s.sessions > 0);
  const worst = live.filter((s) => !isGoal(s))[0];
  const nameOf = (k: string) => screens.find((s) => s.screen_key === k)?.name ?? k;

  return (
    <main className="page stack">
      <div className="row" style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <div className="muted">{project!.client_name} · {project!.name}</div>
          <h1>{worst ? `${worst.name} loses ${worst.exit_rate}% of its visitors` : 'Screens'}</h1>
        </div>
        <div className="kpis">
          <div><div className="lbl">Screens found</div><div className="big">{screens.length}</div></div>
          <div><div className="lbl">Sessions</div><div className="big">{project!.sessions.toLocaleString()}</div></div>
          <div><div className="lbl">Rage clicks</div><div className="big">{live.reduce((a, s) => a + s.rage_clicks, 0)}</div></div>
        </div>
      </div>

      {screens.length === 0 ? (
        <div className="card empty">No data yet. <Link to="/setup">Install the SDK</Link> on the site, then browse a few pages.</div>
      ) : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <h2>Screens, worst exit rate first</h2>
          <table>
            <thead><tr><th style={{ width: 70 }}><span className="sr">Screenshot</span></th><th>Screen</th><th className="n">Sessions</th><th>Exit rate</th><th className="n">Rage clicks</th><th className="n">Median time</th><th className="n">Research</th></tr></thead>
            <tbody>
              {sorted.map((s) => (
                <tr key={s.id} className="click" onClick={() => nav(`/screens/${s.id}`)}>
                  <td>{shot(s.screenshot_mobile, s.screenshot_at) ? <img className="thumb" src={shot(s.screenshot_mobile, s.screenshot_at)!} alt="" /> : <div className="thumb" />}</td>
                  <td><Link to={`/screens/${s.id}`} onClick={(e) => e.stopPropagation()}><b>{s.name}</b></Link><div className="muted small">{s.screen_key}</div></td>
                  <td className="n">{s.sessions.toLocaleString()}</td>
                  <td>{isGoal(s) ? <span className="pill gray">End of journey</span> : <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><div className="bar" style={{ flex: 1 }}><i style={{ width: `${s.exit_rate}%` }} /></div><span style={{ width: 44, textAlign: 'right' }}>{s.exit_rate}%</span></div>}</td>
                  <td className="n">{s.rage_clicks ? <span className="org">{s.rage_clicks}</span> : 0}</td>
                  <td className="n">{fmtMs(s.median_ms)}</td>
                  <td className="n">{s.insights || '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {funnels.length > 0 && (
        <div className="grid2">
          {funnels.map((f) => (
            <div className="card" key={f.id}><h2>{f.name} funnel</h2><FunnelBars steps={f.result} nameOf={nameOf} /></div>
          ))}
        </div>
      )}
    </main>
  );
}
