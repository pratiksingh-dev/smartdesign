import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Funnel, type ScreenRow } from '../api';
import { useProject } from '../App';
import FunnelBars from '../components/FunnelBars';
import { Icon, RangePicker, toast } from '../ui';

export default function Funnels() {
  const { project, days } = useProject();
  const [funnels, setFunnels] = useState<Funnel[] | null>(null);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [device, setDevice] = useState('all');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(''); const [steps, setSteps] = useState<string[]>(['', '']);
  const [err, setErr] = useState('');

  const load = () => { if (project) api.get<Funnel[]>(`/api/v1/projects/${project.id}/funnels?days=${days}&device=${device}`).then(setFunnels).catch((e) => setErr(e.message)); };
  useEffect(load, [project?.id, days, device]);
  useEffect(() => { if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens); }, [project?.id, days]);
  const nameOf = (k: string) => screens.find((s) => s.screen_key === k)?.name ?? k;
  const idOf = (k: string) => screens.find((s) => s.screen_key === k)?.id;
  const create = () => api.post(`/api/v1/projects/${project!.id}/funnels`, { name, steps: steps.filter(Boolean) })
    .then(() => { setName(''); setSteps(['', '']); setErr(''); setCreating(false); toast('Funnel created'); load(); }).catch((e) => setErr(e.message));
  const remove = (f: Funnel) => { if (window.confirm(`Delete the “${f.name}” funnel?`)) api.del(`/api/v1/funnels/${f.id}`).then(() => { toast('Funnel deleted'); load(); }); };

  return (
    <main className="page">
      <div className="ph">
        <div>
          <div className="eyebrow">{project!.client_name} · {project!.name}</div>
          <h1>Funnels</h1>
          <p className="lede">The steps people take toward a goal, and where they give up. Click a step to open that screen.</p>
        </div>
        <div className="row">
          <div className="seg" role="group" aria-label="Device">
            {[['all', 'All devices'], ['mobile', 'Mobile'], ['desktop', 'Desktop']].map(([x, l]) => <button key={x} className={device === x ? 'on' : ''} onClick={() => setDevice(x)}>{l}</button>)}
          </div>
          <RangePicker />
        </div>
      </div>

      {!funnels ? <div className="skel" style={{ height: 260 }} /> : (
        <div className="stack" style={{ gap: 20 }}>
          {funnels.map((f) => {
            const worst = f.result.slice(1).reduce<null | (typeof f.result)[number]>((a, s) => (!a || s.dropFromPrev > a.dropFromPrev ? s : a), null);
            const wi = worst ? f.result.indexOf(worst) : -1;
            const last = f.result[f.result.length - 1];
            return (
              <section className="card" key={f.id}>
                <div className="card-h">
                  <div><h2>{f.name}</h2><div className="sub">{f.result[0]?.sessions.toLocaleString() ?? 0} started · {last?.pct ?? 0}% completed</div></div>
                  <button className="btn s ghost danger" onClick={() => remove(f)}><Icon name="trash" size={14} />Delete</button>
                </div>
                <div className="card-b stack" style={{ gap: 16 }}>
                  <FunnelBars steps={f.result} nameOf={nameOf} />
                  {worst && worst.dropFromPrev > 0 && (
                    <div className="row between" style={{ padding: '12px 14px', background: 'var(--crit-50)', borderRadius: 10 }}>
                      <span className="sm"><b className="crit">Biggest drop:</b> {worst.dropFromPrev}% of people leave between {nameOf(f.result[wi - 1].key)} and {nameOf(worst.key)}.</span>
                      {idOf(f.result[wi - 1].key) && <Link className="btn s" to={`/screens/${idOf(f.result[wi - 1].key)}`}>Open {nameOf(f.result[wi - 1].key)} <Icon name="arrow" size={14} /></Link>}
                    </div>
                  )}
                  <div className="row" style={{ gap: 6 }}>
                    {f.result.map((s, i) => (
                      <span key={s.key} className="row" style={{ gap: 6 }}>
                        {i > 0 && <Icon name="right" size={12} className="t3" />}
                        {idOf(s.key) ? <Link className="badge outline" to={`/screens/${idOf(s.key)}`}>{nameOf(s.key)}</Link> : <span className="badge outline">{nameOf(s.key)}</span>}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            );
          })}

          {creating ? (
            <section className="card">
              <div className="card-h"><h2>New funnel</h2></div>
              <div className="card-b stack" style={{ gap: 10, maxWidth: 560 }}>
                <label className="field">Name<input placeholder="e.g. Checkout" value={name} onChange={(e) => setName(e.target.value)} /></label>
                {steps.map((s, i) => (
                  <div className="row" style={{ gap: 8 }} key={i}>
                    <span className="badge brand" style={{ width: 26, justifyContent: 'center' }}>{i + 1}</span>
                    <select aria-label={`Step ${i + 1}`} value={s} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))} className="grow">
                      <option value="">Choose a screen</option>
                      {screens.map((sc) => <option key={sc.id} value={sc.screen_key}>{sc.name} ({sc.screen_key})</option>)}
                    </select>
                    {steps.length > 2 && <button className="btn s ghost" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>}
                  </div>
                ))}
                <div className="row" style={{ gap: 8 }}>
                  <button className="btn s ghost" onClick={() => setSteps([...steps, ''])}><Icon name="plus" size={14} />Add step</button>
                  <span className="grow" />
                  <button className="btn s ghost" onClick={() => setCreating(false)}>Cancel</button>
                  <button className="btn s pri" disabled={!name || steps.filter(Boolean).length < 2} onClick={create}>Create funnel</button>
                </div>
                {err && <div className="err">{err}</div>}
              </div>
            </section>
          ) : (
            <button className="card pad row" style={{ justifyContent: 'center', borderStyle: 'dashed', color: 'var(--text-2)', fontWeight: 550, background: 'transparent', boxShadow: 'none' }} onClick={() => setCreating(true)}>
              <Icon name="plus" />New funnel
            </button>
          )}
        </div>
      )}
    </main>
  );
}
