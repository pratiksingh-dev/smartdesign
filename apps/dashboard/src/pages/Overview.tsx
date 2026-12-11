import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtMs, shot, type Funnel, type ScreenRow } from '../api';
import { useProject } from '../App';
import FunnelBars from '../components/FunnelBars';
import { Icon, RangePicker, SEV_COLOR, SEV_LABEL, sevOf } from '../ui';

// Leaving after a confirmation page is success, not drop-off. (A per-screen "goal" setting comes later.)
export const isGoal = (key: string) => /confirm|thank|success|complete/i.test(key);

type Sort = 'worst' | 'traffic';

export default function Overview() {
  const { project, days } = useProject();
  const [screens, setScreens] = useState<ScreenRow[] | null>(null);
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [sort, setSort] = useState<Sort>('worst');
  const [sum, setSum] = useState<{ sessions: number; mobile: number; desktop: number } | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!project) return;
    setScreens(null);
    api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens).catch((e) => setErr(e.message));
    api.get<{ sessions: number; mobile: number; desktop: number }>(`/api/v1/projects/${project.id}/summary?days=${days}`).then(setSum).catch(() => setSum(null));
    api.get<Funnel[]>(`/api/v1/projects/${project.id}/funnels?days=${days}`).then(setFunnels).catch(() => setFunnels([]));
  }, [project?.id, days]);

  const header = (
    <div className="ph">
      <div>
        <div className="eyebrow">{project!.client_name} · {project!.name}</div>
        <h1>Screens</h1>
        <p className="lede">Every screen people visit: where they leave, what frustrates them and what research says.</p>
      </div>
      <RangePicker />
    </div>
  );

  if (err) return <main className="page">{header}<div className="card empty err">{err}</div></main>;
  if (!screens) return (
    <main className="page">{header}
      <div className="stats">{[0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 84 }} />)}</div>
      <div className="skel" style={{ height: 240 }} />
    </main>
  );

  const live = screens.filter((s) => s.sessions > 0);
  const candidates = live.filter((s) => !isGoal(s.screen_key));
  const worst = [...candidates].sort((a, b) => b.exit_rate * Math.sqrt(b.sessions) - a.exit_rate * Math.sqrt(a.sessions))[0];
  const rage = live.reduce((a, s) => a + s.rage_clicks, 0);
  const notes = screens.reduce((a, s) => a + s.insights, 0);
  const review = screens.reduce((a, s) => a + s.suggested, 0);
  const nameOf = (k: string) => screens.find((s) => s.screen_key === k)?.name ?? k;
  const sorted = [...screens].sort((a, b) =>
    Number(isGoal(a.screen_key)) - Number(isGoal(b.screen_key)) || Number(!a.sessions) - Number(!b.sessions) ||
    (sort === 'worst' ? b.exit_rate - a.exit_rate : b.sessions - a.sessions));
  const checkout = funnels[0];

  if (screens.length === 0) return (
    <main className="page">{header}
      <div className="card empty-art">
        <Icon name="screens" size={32} />
        <h2>No screens yet</h2>
        <p className="t2">Add the SmartDesign tag to your site and open a few pages. Screens appear here automatically.</p>
        <Link className="btn pri" to="/setup">Install the tag <Icon name="arrow" /></Link>
      </div>
    </main>
  );

  return (
    <main className="page">
      {header}

      <div className="stats">
        <Stat icon="users" k="Sessions" v={(sum?.sessions ?? 0).toLocaleString()} d={sum?.sessions ? `${Math.round((100 * sum.mobile) / sum.sessions)}% mobile · last ${days} days` : `last ${days} days`} />
        <Stat icon="screens" k="Screens found" v={String(screens.length)} d="detected from page URLs" />
        <Stat icon="click" k="Rage clicks" v={String(rage)} d={rage ? 'repeated clicks on one spot' : 'none recorded'} tone={rage ? 'crit' : undefined} />
        <Stat icon="research" k="Research linked" v={String(notes)} d={review ? <Link to="/research">{review} matches to review</Link> : 'notes confirmed on screens'} />
      </div>

      {worst && <Focus s={worst} days={days} />}

      <section className="stack" style={{ gap: 12 }}>
        <div className="row between">
          <h2>All screens <span className="t3" style={{ fontWeight: 400 }}>· {screens.length}</span></h2>
          <div className="seg" role="group" aria-label="Sort screens">
            <button className={sort === 'worst' ? 'on' : ''} onClick={() => setSort('worst')}>Highest drop-off</button>
            <button className={sort === 'traffic' ? 'on' : ''} onClick={() => setSort('traffic')}>Most visited</button>
          </div>
        </div>
        <div className="screens">
          {sorted.map((s) => <ScreenCard key={s.id} s={s} />)}
        </div>
      </section>

      {checkout && (
        <section className="card">
          <div className="card-h">
            <div><h2>{checkout.name} funnel</h2><div className="sub">Share of people who started the funnel and reached each step</div></div>
            <Link className="btn s" to="/funnels">All funnels <Icon name="right" size={14} /></Link>
          </div>
          <div className="card-b"><FunnelBars steps={checkout.result} nameOf={nameOf} /></div>
        </section>
      )}
    </main>
  );
}

function Stat({ icon, k, v, d, tone }: { icon: string; k: string; v: string; d: React.ReactNode; tone?: 'crit' }) {
  return (
    <div className="card stat">
      <span className="k"><Icon name={icon} size={15} />{k}</span>
      <span className={`v ${tone ?? ''}`}>{v}</span>
      <span className="d">{d}</span>
    </div>
  );
}

function Focus({ s, days }: { s: ScreenRow; days: number }) {
  const img = shot(s.screenshot_mobile, s.screenshot_at);
  const points: string[] = [`${s.exits.toLocaleString()} of ${s.sessions.toLocaleString()} visitors ended their visit here in the last ${days} days.`];
  if (s.rage_clicks) points.push(`${s.rage_clicks} rage clicks: something looks clickable but doesn’t respond.`);
  if (s.avg_scroll != null && s.avg_scroll < 0.75) points.push(`On average visitors only see the top ${Math.round(s.avg_scroll * 100)}% of the screen.`);
  if (s.insights || s.suggested) points.push(`${s.insights + s.suggested} research notes mention this screen.`);
  return (
    <section className="card focus">
      <div className="phone">{img && <img src={img} alt="" />}</div>
      <div>
        <span className="badge crit"><Icon name="flag" size={12} />Fix this first</span>
        <h2 style={{ marginTop: 10 }}>{s.name} loses {s.exit_rate}% of its visitors</h2>
        <ul>{points.map((p) => <li key={p}><Icon name="right" size={14} />{p}</li>)}</ul>
        <Link className="btn pri" to={`/screens/${s.id}`}>Open screen workspace <Icon name="arrow" /></Link>
      </div>
    </section>
  );
}

function ScreenCard({ s }: { s: ScreenRow }) {
  const img = shot(s.screenshot_mobile, s.screenshot_at);
  const goal = isGoal(s.screen_key);
  const sev = sevOf(s.exit_rate);
  return (
    <Link to={`/screens/${s.id}`} className="card sc">
      <div className="art">
        <div className="frame">{img ? <img src={img} alt="" loading="lazy" /> : <div style={{ height: 200 }} className="skel" />}</div>
      </div>
      <div className="body">
        <div>
          <div className="row between" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
            <div className="name">{s.name}</div>
            {goal ? <span className="badge good"><Icon name="target" size={11} />Goal</span>
              : s.sessions ? <span className={`badge ${sev}`}>{SEV_LABEL[sev]}</span> : <span className="badge">No visits</span>}
          </div>
          <div className="key">{s.screen_key}</div>
        </div>
        {!goal && (
          <div>
            <div className="row between xs" style={{ marginBottom: 5 }}>
              <span className="t2">Exit rate</span><b className="num" style={{ fontSize: 13 }}>{s.exit_rate}%</b>
            </div>
            <div className="meter"><i style={{ width: `${Math.max(s.exit_rate, 1)}%`, background: SEV_COLOR[sev] }} /></div>
          </div>
        )}
        <div className="meta">
          <span><b>{s.sessions.toLocaleString()}</b>visitors</span>
          <span><b className={s.rage_clicks ? 'crit' : ''}>{s.rage_clicks}</b>rage clicks</span>
          <span><b>{fmtMs(s.median_ms)}</b>median time</span>
        </div>
        {(s.insights > 0 || s.suggested > 0) && (
          <div className="row xs" style={{ gap: 6 }}>
            {s.insights > 0 && <span className="badge brand"><Icon name="quote" size={11} />{s.insights} research</span>}
            {s.suggested > 0 && <span className="badge warn">{s.suggested} to review</span>}
          </div>
        )}
      </div>
    </Link>
  );
}
