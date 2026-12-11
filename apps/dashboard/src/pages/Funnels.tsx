import { useEffect, useState } from 'react';
import { api, type Funnel, type ScreenRow } from '../api';
import { useProject } from '../App';
import FunnelBars from '../components/FunnelBars';

export default function Funnels() {
  const { project, days } = useProject();
  const [funnels, setFunnels] = useState<Funnel[]>([]);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [device, setDevice] = useState('all');
  const [name, setName] = useState(''); const [steps, setSteps] = useState<string[]>(['', '']);
  const [err, setErr] = useState('');

  const load = () => project && api.get<Funnel[]>(`/api/v1/projects/${project.id}/funnels?days=${days}&device=${device}`).then(setFunnels);
  useEffect(() => { load(); }, [project?.id, days, device]);
  useEffect(() => { if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens); }, [project?.id, days]);
  const nameOf = (k: string) => screens.find((s) => s.screen_key === k)?.name ?? k;
  const create = () => api.post(`/api/v1/projects/${project!.id}/funnels`, { name, steps: steps.filter(Boolean) })
    .then(() => { setName(''); setSteps(['', '']); setErr(''); load(); }).catch((e) => setErr(e.message));

  return (
    <main className="page stack">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <h1>Funnels</h1>
        <div className="seg" role="group" aria-label="Device">
          {['all', 'mobile', 'desktop'].map((x) => <button key={x} className={device === x ? 'on' : ''} onClick={() => setDevice(x)}>{x === 'all' ? 'All devices' : x[0].toUpperCase() + x.slice(1)}</button>)}
        </div>
      </div>
      <div className="grid2">
        {funnels.map((f) => (
          <section className="card" key={f.id}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2>{f.name}</h2>
              <button className="btn sm ghost" onClick={() => api.del(`/api/v1/funnels/${f.id}`).then(load)}>Delete</button>
            </div>
            <FunnelBars steps={f.result} nameOf={nameOf} />
            {(() => {
              const worst = f.result.slice(1).reduce<null | (typeof f.result)[number]>((a, s) => (!a || s.dropFromPrev > a.dropFromPrev ? s : a), null);
              const i = worst ? f.result.indexOf(worst) : -1;
              return worst && worst.dropFromPrev > 0 ? <p className="small org" style={{ fontWeight: 600, margin: '10px 0 0' }}>Biggest drop: {worst.dropFromPrev}% leave between {nameOf(f.result[i - 1].key)} and {nameOf(worst.key)}.</p> : null;
            })()}
          </section>
        ))}
        <section className="card stack" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>New funnel</h2>
          <input aria-label="Funnel name" placeholder="Name, e.g. Checkout" value={name} onChange={(e) => setName(e.target.value)} />
          {steps.map((s, i) => (
            <div className="row" style={{ gap: 8 }} key={i}>
              <select aria-label={`Step ${i + 1}`} value={s} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? e.target.value : x)))} style={{ flex: 1 }}>
                <option value="">Step {i + 1}: choose a screen</option>
                {screens.map((sc) => <option key={sc.id} value={sc.screen_key}>{sc.name} ({sc.screen_key})</option>)}
              </select>
              {steps.length > 2 && <button className="btn sm ghost" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}>Remove</button>}
            </div>
          ))}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm ghost" onClick={() => setSteps([...steps, ''])}>Add step</button>
            <button className="btn sm pri" disabled={!name || steps.filter(Boolean).length < 2} onClick={create}>Create funnel</button>
          </div>
          {err && <div className="err">{err}</div>}
        </section>
      </div>
    </main>
  );
}
