import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtMs, shot, SOURCE_LABELS, type Design, type Hypothesis, type Insight, type ScreenDetail, type ScreenRow } from '../api';
import { useProject } from '../App';
import Heatmap from '../components/Heatmap';
import FunnelBars from '../components/FunnelBars';

type Mode = 'clicks' | 'rage' | 'scroll' | 'off';

export default function Workspace() {
  const { id } = useParams();
  const { project, days } = useProject();
  const [device, setDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [mode, setMode] = useState<Mode>('clicks');
  const [view, setView] = useState<string>('live'); // 'live' or a design id
  const [d, setD] = useState<ScreenDetail | null>(null);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    api.get<ScreenDetail>(`/api/v1/screens/${id}?days=${days}&device=${device}`).then(setD).catch((e) => setErr(e.message));
  }, [id, days, device]);
  useEffect(load, [load]);
  useEffect(() => { if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens); }, [project?.id, days]);

  const nameOf = useCallback((k: string) => screens.find((s) => s.screen_key === k)?.name ?? k, [screens]);
  if (err) return <main className="page"><p className="err">{err}</p></main>;
  if (!d) return <main className="page"><p className="muted">Loading…</p></main>;

  const { screen, behaviour: b } = d;
  const rate = (dev: string) => b.devices.find((x) => x.device === dev);
  const design = d.designs.find((x) => x.id === view);
  const userInsights = d.insights.filter((i) => i.kind === 'user');
  const marketInsights = d.insights.filter((i) => i.kind === 'market');
  const src = shot(device === 'mobile' ? screen.screenshot_mobile : screen.screenshot_desktop, screen.screenshot_at);

  return (
    <main className="page stack">
      <div className="row" style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <div>
          <div className="muted small"><Link to="/">Screens</Link> › {screen.screen_key}</div>
          <h1>{b.sessions ? `${b.exit_rate}% of ${device} visitors leave on ${screen.name}` : screen.name}</h1>
        </div>
        <div className="kpis">
          <div><div className="lbl">Reached screen ({device})</div><div className="big">{b.sessions.toLocaleString()}</div></div>
          <div><div className="lbl">Left here</div><div className="big org">{b.exits.toLocaleString()}</div></div>
          <div><div className="lbl">Exit rate mobile / desktop</div><div className="big">{rate('mobile')?.exit_rate ?? '–'}% / {rate('desktop')?.exit_rate ?? '–'}%</div></div>
          <div><div className="lbl">Median time</div><div className="big">{fmtMs(b.median_ms)}</div></div>
        </div>
      </div>

      <div className="ws">
        <section className="ws-left card" aria-label="Screen">
          <div className="row" style={{ gap: 8, marginBottom: 10 }}>
            <div className="seg" role="group" aria-label="Device">
              {(['mobile', 'desktop'] as const).map((x) => <button key={x} className={device === x ? 'on' : ''} onClick={() => setDevice(x)}>{x === 'mobile' ? 'Mobile' : 'Desktop'}</button>)}
            </div>
            <div className="seg" role="group" aria-label="Version">
              <button className={view === 'live' ? 'on' : ''} onClick={() => setView('live')}>Live</button>
              {d.designs.map((x) => <button key={x.id} className={view === x.id ? 'on' : ''} onClick={() => setView(x.id)}>{x.label}</button>)}
            </div>
          </div>
          {view === 'live' ? (
            <>
              <div className="seg" role="group" aria-label="Overlay" style={{ marginBottom: 10 }}>
                {([['clicks', 'Clicks'], ['rage', 'Rage clicks'], ['scroll', 'Scroll'], ['off', 'Off']] as const).map(([k, l]) => (
                  <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>
                ))}
              </div>
              <Heatmap src={src} device={device} clicks={b.clicks} mode={mode} scroll={b.scroll_reach} />
              <div className="row small muted" style={{ marginTop: 8, justifyContent: 'space-between' }}>
                <span>{b.clicks.length} clicks · captured {screen.screenshot_at ? new Date(screen.screenshot_at).toLocaleDateString() : 'soon'}</span>
                <button className="btn sm ghost" onClick={() => api.post(`/api/v1/screens/${screen.id}/capture`, {}).then(() => setTimeout(load, 8000))}>Retake screenshot</button>
              </div>
            </>
          ) : design && <FigmaEmbed design={design} />}
        </section>

        <div className="ws-right stack">
          <Signals d={d} device={device} />

          {d.funnels.map((f) => {
            const i = f.result.findIndex((s) => s.key === screen.screen_key);
            const next = f.result[i + 1];
            return (
              <section className="card" key={f.id}>
                <h2>{f.name} funnel · step {i + 1} of {f.result.length}</h2>
                <FunnelBars steps={f.result} nameOf={nameOf} highlight={screen.screen_key} />
                {next && <p className="small org" style={{ margin: '10px 0 0', fontWeight: 600 }}>{next.dropFromPrev}% of {device} users who reach this step don’t reach {nameOf(next.key)}.</p>}
              </section>
            );
          })}
          {!d.funnels.length && <section className="card muted">This screen isn’t in a funnel yet. <Link to="/funnels">Create one</Link> to see its drop-off.</section>}

          <Behaviour d={d} />
          <InsightPanel title="User research" kind="user" items={userInsights} screenId={screen.id} projectId={screen.project_id} reload={load} />
          <InsightPanel title="Market research" kind="market" items={marketInsights} screenId={screen.id} projectId={screen.project_id} reload={load} />
          <Designs designs={d.designs} screenId={screen.id} reload={load} onShow={setView} />
          <Hypotheses list={d.hypotheses} designs={d.designs} screenId={screen.id} reload={load} />
        </div>
      </div>
    </main>
  );
}

/** Plain-language findings from the numbers. Rule-based, so every line can be traced to data. */
function Signals({ d, device }: { d: ScreenDetail; device: string }) {
  const b = d.behaviour;
  const lines = useMemo(() => {
    const out: string[] = [];
    const m = b.devices.find((x) => x.device === 'mobile'), dk = b.devices.find((x) => x.device === 'desktop');
    if (m && dk && m.sessions >= 5 && dk.sessions >= 5 && m.exit_rate - dk.exit_rate >= 10) out.push(`Mobile visitors leave ${(m.exit_rate - dk.exit_rate).toFixed(0)} points more often than desktop (${m.exit_rate}% vs ${dk.exit_rate}%).`);
    const bottom = b.scroll_reach.find((s) => s.depth === 0.95);
    if (bottom && bottom.pct < 60 && b.sessions >= 5) out.push(`Only ${bottom.pct}% of ${device} visitors scroll to the bottom of the screen, where the main action may be.`);
    const rage = b.elements.filter((e) => e.rage > 0).slice(0, 2);
    for (const e of rage) out.push(`${e.rage} rage clicks on “${e.text ?? e.selector}”: it may look clickable but do nothing.`);
    if (b.errors) out.push(`${b.errors} JavaScript errors happened on this screen.`);
    const confirmed = d.insights.filter((i) => i.link_status === 'confirmed').length;
    const suggested = d.insights.filter((i) => i.link_status === 'suggested').length;
    if (confirmed || suggested) out.push(`${confirmed} research notes confirmed for this screen${suggested ? `, ${suggested} more suggested and waiting for review` : ''}.`);
    return out;
  }, [d, device]);
  if (!lines.length) return null;
  return (
    <section className="card signals">
      <h2>What the data says</h2>
      <ul style={{ margin: 0, paddingLeft: 18 }}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="small muted" style={{ margin: '8px 0 0' }}>Computed from the numbers on this page. AI summaries come later.</p>
    </section>
  );
}

function Behaviour({ d }: { d: ScreenDetail }) {
  const b = d.behaviour;
  const bottom = b.scroll_reach.find((s) => s.depth === 0.95)?.pct ?? 0;
  return (
    <section className="card">
      <h2>Behaviour on this screen</h2>
      <div className="kpis" style={{ marginBottom: 12 }}>
        <div><div className="big">{b.rage_clicks}</div><div className="lbl">rage clicks</div></div>
        <div><div className="big">{bottom}%</div><div className="lbl">scroll to the bottom</div></div>
        <div><div className="big">{fmtMs(b.median_ms)}</div><div className="lbl">median time on screen</div></div>
        <div><div className="big">{b.errors}</div><div className="lbl">JS errors</div></div>
      </div>
      {b.elements.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>Element</th><th className="n">Clicks</th><th className="n">Rage clicks</th></tr></thead>
            <tbody>{b.elements.slice(0, 6).map((e) => (
              <tr key={e.selector}><td>{e.text ? <b>{e.text}</b> : null} <span className="muted small">{e.selector}</span></td><td className="n">{e.clicks}</td><td className={`n ${e.rage ? 'org' : ''}`}>{e.rage}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function InsightPanel({ title, kind, items, screenId, projectId, reload }: { title: string; kind: 'user' | 'market'; items: Insight[]; screenId: string; projectId: string; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState(''); const [source, setSource] = useState(kind === 'user' ? 'interview' : 'competitor'); const [label, setLabel] = useState('');
  const [err, setErr] = useState('');
  const confirm = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { link_status: 'confirmed' }).then(reload);
  const unlink = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { screen_id: null }).then(reload);
  const add = () => api.post(`/api/v1/projects/${projectId}/insights`, { text, source_type: source, source_label: label || undefined, kind, screen_id: screenId })
    .then(() => { setText(''); setLabel(''); setAdding(false); setErr(''); reload(); }).catch((e) => setErr(e.message));
  const sources = kind === 'user' ? ['interview', 'survey', 'usability_test', 'review', 'support_ticket', 'other'] : ['competitor', 'report', 'other'];
  return (
    <section className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <h2 style={{ margin: 0 }}>{title} · {items.filter((i) => i.link_status === 'confirmed').length} linked</h2>
        <button className="btn sm ghost" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Add note'}</button>
      </div>
      {adding && (
        <div className="stack" style={{ gap: 8, marginBottom: 12 }}>
          <textarea aria-label="Note" placeholder={kind === 'user' ? 'What did the user say or do?' : 'What did you learn about the market or competitors?'} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ gap: 8 }}>
            <select aria-label="Source type" value={source} onChange={(e) => setSource(e.target.value)}>{sources.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}</select>
            <input aria-label="Source" placeholder="Source, e.g. Interview P4" value={label} onChange={(e) => setLabel(e.target.value)} style={{ flex: 1 }} />
            <button className="btn pri sm" disabled={text.trim().length < 3} onClick={add}>Save</button>
          </div>
          {err && <div className="err">{err}</div>}
        </div>
      )}
      {items.length === 0 && !adding && <p className="muted" style={{ margin: 0 }}>Nothing linked yet. Add a note, or import research on the <Link to="/research">Research</Link> page.</p>}
      <div className="stack" style={{ gap: 8 }}>
        {items.map((i) => (
          <div className="quote" key={i.id}>
            “{i.text}”
            <div className="src">
              <span>{SOURCE_LABELS[i.source_type] ?? i.source_type}{i.source_label ? ` · ${i.source_label}` : ''}</span>
              {i.link_status === 'suggested' ? (
                <>
                  <span className="pill sug" title={i.link_reason ?? ''}>Suggested match</span>
                  <button className="btn sm pri" onClick={() => confirm(i)}>Confirm</button>
                  <button className="btn sm ghost" onClick={() => unlink(i)}>Not this screen</button>
                </>
              ) : <span className="pill">Confirmed</span>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const figmaEmbedUrl = (url: string) => `https://www.figma.com/embed?embed_host=journey-mapper&url=${encodeURIComponent(url)}`;

function FigmaEmbed({ design }: { design: Design }) {
  return (
    <div>
      <iframe className="figma" title={`Figma design: ${design.label}`} src={figmaEmbedUrl(design.figma_url)} allowFullScreen />
      <a className="small" href={design.figma_url} target="_blank" rel="noreferrer">Open in Figma</a>
    </div>
  );
}

function Designs({ designs, screenId, reload, onShow }: { designs: Design[]; screenId: string; reload: () => void; onShow: (id: string) => void }) {
  const [label, setLabel] = useState(''); const [url, setUrl] = useState(''); const [err, setErr] = useState('');
  const add = () => api.post(`/api/v1/screens/${screenId}/designs`, { label, figma_url: url }).then(() => { setLabel(''); setUrl(''); setErr(''); reload(); }).catch((e) => setErr(e.message));
  return (
    <section className="card">
      <h2>Designs for this screen</h2>
      {designs.map((x) => (
        <div key={x.id} className="row" style={{ justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
          <span><b>{x.label}</b> <span className="muted small">linked {new Date(x.created_at).toLocaleDateString()}</span></span>
          <span className="row" style={{ gap: 6 }}>
            <button className="btn sm ghost" onClick={() => onShow(x.id)}>Compare with live</button>
            <button className="btn sm ghost" onClick={() => api.del(`/api/v1/designs/${x.id}`).then(reload)}>Remove</button>
          </span>
        </div>
      ))}
      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <input aria-label="Design name" placeholder="Name, e.g. Payment v2" value={label} onChange={(e) => setLabel(e.target.value)} />
        <input aria-label="Figma link" placeholder="https://www.figma.com/design/…" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 1 }} />
        <button className="btn sm pri" disabled={!label || !url} onClick={add}>Link Figma frame</button>
      </div>
      {err && <div className="err">{err}</div>}
    </section>
  );
}

function Hypotheses({ list, designs, screenId, reload }: { list: Hypothesis[]; designs: Design[]; screenId: string; reload: () => void }) {
  const [statement, setStatement] = useState(''); const [expected, setExpected] = useState(''); const [designId, setDesignId] = useState('');
  const [err, setErr] = useState('');
  const add = () => api.post(`/api/v1/screens/${screenId}/hypotheses`, { statement, expected: expected || undefined, design_id: designId || undefined })
    .then(() => { setStatement(''); setExpected(''); setDesignId(''); setErr(''); reload(); }).catch((e) => setErr(e.message));
  const setStatus = (h: Hypothesis, status: Hypothesis['status']) => api.patch(`/api/v1/hypotheses/${h.id}`, { status }).then(reload);
  return (
    <section className="card">
      <h2>Next iteration</h2>
      {list.map((h) => {
        const ds = designs.find((x) => x.id === h.design_id);
        const m = h.measurement;
        return (
          <div key={h.id} style={{ borderBottom: '1px solid var(--line)', padding: '10px 0' }}>
            <div><b>{h.statement}</b></div>
            {h.expected && <div className="small muted">Expected: {h.expected}</div>}
            <div className="loop" style={{ marginTop: 10 }}>
              <div><div className="small"><b>1. Hypothesis</b></div><div className="small muted">Created {new Date(h.created_at).toLocaleDateString()}</div></div>
              <div className={ds ? '' : 'todo'}><div className="small"><b>2. Design</b></div><div className="small muted">{ds ? ds.label : 'No Figma frame linked'}</div></div>
              <div className={h.status === 'shipped' ? '' : 'todo'}><div className="small"><b>3. Shipped</b></div><div className="small muted">{h.shipped_at ? new Date(h.shipped_at).toLocaleDateString() : 'Not yet'}</div></div>
              <div className={m?.after.sessions ? '' : 'todo'}>
                <div className="small"><b>4. Result</b></div>
                <div className="small muted">
                  {m ? (m.after.sessions ? <>Exit rate {m.before.exit_rate ?? '–'}% → <b className={m.after.exit_rate! < (m.before.exit_rate ?? 0) ? 'green' : 'org'}>{m.after.exit_rate}%</b> ({m.window_days} days each side)</> : 'Collecting data after release') : 'Measured after release'}
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 6, marginTop: 8 }}>
              {h.status !== 'shipped' && <button className="btn sm" onClick={() => setStatus(h, 'shipped')}>Mark as shipped today</button>}
              {h.status === 'shipped' && <button className="btn sm ghost" onClick={() => setStatus(h, 'designing')}>Undo shipped</button>}
            </div>
          </div>
        );
      })}
      <div className="stack" style={{ gap: 8, marginTop: 10 }}>
        <textarea aria-label="Hypothesis" placeholder="If we … then … because … (e.g. If we move Pay above the fold on mobile, fewer people will leave, because 64% never scroll to it)" value={statement} onChange={(e) => setStatement(e.target.value)} />
        <div className="row" style={{ gap: 8 }}>
          <input aria-label="Expected result" placeholder="Expected result, e.g. exit rate under 25%" value={expected} onChange={(e) => setExpected(e.target.value)} style={{ flex: 1 }} />
          <select aria-label="Linked design" value={designId} onChange={(e) => setDesignId(e.target.value)}>
            <option value="">No design yet</option>{designs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
          <button className="btn sm pri" disabled={statement.trim().length < 5} onClick={add}>Add hypothesis</button>
        </div>
        {err && <div className="err">{err}</div>}
      </div>
    </section>
  );
}
