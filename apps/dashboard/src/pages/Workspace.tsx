import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, fmtMs, shot, SOURCE_LABELS, type Design, type Hypothesis, type Insight, type ScreenDetail, type ScreenRow } from '../api';
import { useProject } from '../App';
import Heatmap, { type Overlay } from '../components/Heatmap';
import FunnelBars from '../components/FunnelBars';
import { fmtReason, Icon, RangePicker, SEV_LABEL, SOURCE_ICON, sevOf, toast } from '../ui';
import { isGoal } from './Overview';

type Device = 'mobile' | 'desktop';

export default function Workspace() {
  const { id } = useParams();
  const { project, days, setToReview } = useProject();
  const [device, setDevice] = useState<Device>('mobile');
  const [mode, setMode] = useState<Overlay>('clicks');
  const [view, setView] = useState<string>('live'); // 'live' or a design id
  const [d, setD] = useState<ScreenDetail | null>(null);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [err, setErr] = useState('');
  const [capturing, setCapturing] = useState(false);

  const load = useCallback(() => {
    api.get<ScreenDetail>(`/api/v1/screens/${id}?days=${days}&device=${device}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message));
  }, [id, days, device]);
  useEffect(load, [load]);
  useEffect(() => { setD(null); setView('live'); }, [id]);
  useEffect(() => { if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens).catch(() => {}); }, [project?.id, days]);
  // Keep the nav's "to review" badge in step after confirming notes here.
  const reload = useCallback(() => {
    load();
    if (project) api.get<Insight[]>(`/api/v1/projects/${project.id}/insights`).then((r) => setToReview(r.filter((i) => i.link_status === 'suggested').length)).catch(() => {});
  }, [load, project?.id]);

  const nameOf = useCallback((k: string) => screens.find((s) => s.screen_key === k)?.name ?? k, [screens]);
  if (err) return <main className="page"><div className="card empty"><p className="err">{err}</p><Link to="/">Back to screens</Link></div></main>;
  if (!d) return (
    <main className="page">
      <div className="skel" style={{ height: 64 }} />
      <div className="stats">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 84 }} />)}</div>
      <div className="ws"><div className="skel" style={{ height: 560 }} /><div className="skel" style={{ height: 560 }} /></div>
    </main>
  );

  const { screen, behaviour: b } = d;
  const rate = (dev: string) => b.devices.find((x) => x.device === dev);
  const design = d.designs.find((x) => x.id === view);
  const src = shot(device === 'mobile' ? screen.screenshot_mobile : screen.screenshot_desktop, screen.screenshot_at);
  const goal = isGoal(screen.screen_key);
  const sev = sevOf(b.exit_rate);
  const bottom = b.scroll_reach.find((s) => s.depth === 0.95)?.pct;

  const retake = async () => {
    setCapturing(true);
    try {
      await api.post(`/api/v1/screens/${screen.id}/capture`, {});
      toast('Taking new screenshots…');
      setTimeout(() => { load(); setCapturing(false); }, 9000);
    } catch (e) { toast((e as Error).message); setCapturing(false); }
  };

  return (
    <main className="page">
      <div className="ph">
        <div>
          <div className="eyebrow"><Link to="/" className="row" style={{ gap: 4 }}><Icon name="back" size={13} />Screens</Link><span className="t3">/</span><span>{screen.name}</span></div>
          <ScreenTitle id={screen.id} name={screen.name} onSaved={load} />
          <div className="row sm t2" style={{ gap: 10, marginTop: 4 }}>
            <span className="mono">{screen.screen_key}</span>
            {screen.sample_url && <a href={screen.sample_url} target="_blank" rel="noreferrer" className="row" style={{ gap: 4 }}>Open live page <Icon name="ext" size={13} /></a>}
          </div>
        </div>
        <RangePicker />
      </div>

      <div className="stats">
        <WsStat icon="users" k={`Visitors on ${device}`} v={b.sessions.toLocaleString()} d={`${b.views.toLocaleString()} screen views`} />
        <WsStat icon="exit" k="Left on this screen" v={goal ? '—' : `${b.exit_rate}%`} tone={goal ? undefined : sev}
          d={goal ? 'Goal screen: leaving here is success' : <><span className={`badge ${sev}`} style={{ marginRight: 6 }}>{SEV_LABEL[sev]}</span>{b.exits.toLocaleString()} people</>} />
        <WsStat icon="phone" k="Exit: mobile / desktop" v={`${rate('mobile')?.exit_rate ?? '–'}% / ${rate('desktop')?.exit_rate ?? '–'}%`} d="share of visitors who left here" />
        <WsStat icon="click" k="Rage clicks" v={String(b.rage_clicks)} tone={b.rage_clicks ? 'crit' : undefined} d={b.errors ? `${b.errors} JavaScript errors` : 'no JavaScript errors'} />
        <WsStat icon="scroll" k="Reach the bottom" v={bottom != null ? `${bottom}%` : '–'} d={`median time ${fmtMs(b.median_ms)}`} />
      </div>

      <div className="ws">
        <section className="card ws-left" aria-label="Screen preview" style={{ overflow: 'hidden' }}>
          <div className="viewer-tools">
            <div className="seg" role="group" aria-label="Device">
              <button className={device === 'mobile' ? 'on' : ''} onClick={() => setDevice('mobile')}><Icon name="phone" size={14} />Mobile</button>
              <button className={device === 'desktop' ? 'on' : ''} onClick={() => setDevice('desktop')}><Icon name="desktop" size={14} />Desktop</button>
            </div>
            {d.designs.length > 0 && (
              <div className="seg" role="group" aria-label="Version">
                <button className={view === 'live' ? 'on' : ''} onClick={() => setView('live')}>Live</button>
                {d.designs.map((x) => <button key={x.id} className={view === x.id ? 'on' : ''} onClick={() => setView(x.id)}><Icon name="figma" size={13} />{x.label}</button>)}
              </div>
            )}
          </div>
          {view === 'live' || !design ? (
            <>
              <div className="viewer-tools" style={{ paddingTop: 10, paddingBottom: 10 }}>
                <div className="seg" role="group" aria-label="Overlay">
                  {([['clicks', 'Clicks'], ['rage', 'Rage'], ['scroll', 'Scroll'], ['off', 'None']] as const).map(([k, l]) => (
                    <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>
                  ))}
                </div>
                {(mode === 'clicks' || mode === 'rage') && <span className="legend">Few<span className="ramp" />Many</span>}
                {mode === 'scroll' && <span className="legend">Darker = fewer people saw it</span>}
              </div>
              <div className="stage">
                <Heatmap src={src} device={device} clicks={b.clicks} mode={mode} scroll={b.scroll_reach} />
              </div>
              <div className="viewer-foot">
                <span>{mode === 'rage' ? `${b.clicks.filter((c) => c.rage).length} rage clicks` : `${b.clicks.length.toLocaleString()} clicks`} · screenshot {screen.screenshot_at ? new Date(screen.screenshot_at).toLocaleDateString() : 'pending'}</span>
                <button className="btn s ghost" disabled={capturing} onClick={retake}><Icon name="refresh" size={14} />{capturing ? 'Capturing…' : 'Retake'}</button>
              </div>
            </>
          ) : <FigmaEmbed design={design} />}
        </section>

        <div className="stack" style={{ gap: 20 }}>
          <Signals d={d} device={device} />

          {d.funnels.map((f) => {
            const i = f.result.findIndex((s) => s.key === screen.screen_key);
            return (
              <section className="card" key={f.id}>
                <div className="card-h"><div><h2>{f.name} funnel</h2><div className="sub">This screen is step {i + 1} of {f.result.length} · {device} visitors</div></div></div>
                <div className="card-b"><FunnelBars steps={f.result} nameOf={nameOf} highlight={screen.screen_key} /></div>
              </section>
            );
          })}
          {!d.funnels.length && (
            <section className="card pad row between">
              <span className="t2">This screen isn’t part of a funnel yet.</span>
              <Link className="btn s" to="/funnels"><Icon name="plus" size={14} />Create a funnel</Link>
            </section>
          )}

          <ResearchPanel items={d.insights} screenId={screen.id} projectId={screen.project_id} reload={reload} />
          <Elements d={d} />
          <Iterations key={screen.id} designs={d.designs} hypotheses={d.hypotheses} screenId={screen.id} reload={load} onShow={(x) => { setView(x); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
        </div>
      </div>
    </main>
  );
}

function WsStat({ icon, k, v, d, tone }: { icon: string; k: string; v: string; d: React.ReactNode; tone?: string }) {
  return (
    <div className="card stat">
      <span className="k"><Icon name={icon} size={15} />{k}</span>
      <span className={`v ${tone === 'crit' ? 'crit' : ''}`}>{v}</span>
      <span className="d">{d}</span>
    </div>
  );
}

function ScreenTitle({ id, name, onSaved }: { id: string; name: string; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState(name);
  useEffect(() => setV(name), [name]);
  const save = () => {
    if (!v.trim() || v === name) { setEdit(false); return; }
    api.patch(`/api/v1/screens/${id}`, { name: v.trim() }).then(() => { setEdit(false); toast('Screen renamed'); onSaved(); }).catch((e) => toast(e.message));
  };
  if (edit) return (
    <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <input autoFocus aria-label="Screen name" value={v} onChange={(e) => setV(e.target.value)} style={{ fontSize: 18, fontWeight: 600, minWidth: 280 }} />
      <button className="btn pri s" type="submit">Save</button>
      <button className="btn ghost s" type="button" onClick={() => { setV(name); setEdit(false); }}>Cancel</button>
    </form>
  );
  return (
    <div className="row" style={{ gap: 6 }}>
      <h1>{name}</h1>
      <button className="btn ghost s" onClick={() => setEdit(true)} title="Rename this screen">Rename</button>
    </div>
  );
}

/** Plain-language findings from the numbers. Rule-based, so every line can be traced to data. */
function Signals({ d, device }: { d: ScreenDetail; device: string }) {
  const b = d.behaviour;
  const lines = useMemo(() => {
    const out: { tone: 'crit' | 'warn' | 'brand'; icon: string; text: React.ReactNode; src: string }[] = [];
    const m = b.devices.find((x) => x.device === 'mobile'), dk = b.devices.find((x) => x.device === 'desktop');
    if (m && dk && m.sessions >= 5 && dk.sessions >= 5 && m.exit_rate - dk.exit_rate >= 10)
      out.push({ tone: 'crit', icon: 'phone', text: <><b>Mobile is the problem.</b> {m.exit_rate}% of mobile visitors leave here, against {dk.exit_rate}% on desktop.</>, src: `Funnel data · ${m.sessions + dk.sessions} sessions` });
    const bottom = b.scroll_reach.find((s) => s.depth === 0.95);
    const half = b.scroll_reach.find((s) => s.depth === 0.5);
    if (bottom && bottom.pct < 60 && b.sessions >= 5)
      out.push({ tone: 'warn', icon: 'scroll', text: <><b>Most people never reach the bottom.</b> Only {bottom.pct}% of {device} visitors scroll all the way{half ? `, ${half.pct}% get halfway` : ''}. Anything important down there goes unseen.</>, src: 'Scroll depth' });
    for (const e of b.elements.filter((x) => x.rage > 0).slice(0, 2))
      out.push({ tone: 'crit', icon: 'click', text: <><b>“{e.text ?? e.selector}” frustrates people.</b> {e.rage} rage clicks: it may look clickable but not respond, or respond too slowly.</>, src: `Click data · ${e.clicks} clicks on this element` });
    if (b.errors) out.push({ tone: 'warn', icon: 'bug', text: <><b>{b.errors} JavaScript errors</b> happened on this screen.</>, src: 'Error tracking' });
    const confirmed = d.insights.filter((i) => i.link_status === 'confirmed').length;
    const suggested = d.insights.filter((i) => i.link_status === 'suggested').length;
    if (confirmed || suggested)
      out.push({ tone: 'brand', icon: 'quote', text: <><b>{confirmed + suggested} research notes</b> talk about this screen{suggested ? ` (${suggested} still to review)` : ''}. Check whether they explain the numbers above.</>, src: 'User & market research' });
    return out;
  }, [d, device]);
  return (
    <section className="card">
      <div className="card-h"><div><h2 className="row" style={{ gap: 8 }}><Icon name="sparkle" size={16} />What the data says</h2><div className="sub">Findings computed from this screen’s numbers and research</div></div></div>
      {lines.length ? (
        <div className="signals">
          {lines.map((l, i) => (
            <div className="sig" key={i}>
              <span className={`ic ${l.tone}`}><Icon name={l.icon} size={15} /></span>
              <div><div>{l.text}</div><div className="src">{l.src}</div></div>
            </div>
          ))}
        </div>
      ) : <div className="card-b t2">Nothing stands out on {device} yet. Findings appear as more sessions come in.</div>}
    </section>
  );
}

function Elements({ d }: { d: ScreenDetail }) {
  const b = d.behaviour;
  if (!b.elements.length) return null;
  const max = Math.max(...b.elements.map((e) => e.clicks));
  return (
    <section className="card">
      <div className="card-h"><div><h2>What people click</h2><div className="sub">Top elements on this screen</div></div></div>
      <div className="card-b" style={{ paddingTop: 6, paddingBottom: 6 }}>
        <table className="els">
          <thead><tr><th>Element</th><th className="n">Clicks</th><th className="n">Rage</th></tr></thead>
          <tbody>{b.elements.slice(0, 8).map((e) => (
            <tr key={e.selector}>
              <td>
                <div>{e.text ? <b style={{ fontWeight: 550 }}>{e.text}</b> : <span className="t3">(no label)</span>}<span className="sel mono">{e.selector}</span></div>
                <div style={{ height: 4, borderRadius: 99, background: 'var(--sunken)', marginTop: 6, maxWidth: 260 }}><div style={{ height: 4, borderRadius: 99, width: `${(100 * e.clicks) / max}%`, background: e.rage ? 'var(--crit)' : 'var(--brand)' }} /></div>
              </td>
              <td className="n">{e.clicks}</td>
              <td className={`n ${e.rage ? 'crit' : 't3'}`} style={{ fontWeight: e.rage ? 650 : 400 }}>{e.rage}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function ResearchPanel({ items, screenId, projectId, reload }: { items: Insight[]; screenId: string; projectId: string; reload: () => void }) {
  const [kind, setKind] = useState<'user' | 'market'>('user');
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState(''); const [source, setSource] = useState('interview'); const [label, setLabel] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => setSource(kind === 'user' ? 'interview' : 'competitor'), [kind]);
  const shown = items.filter((i) => i.kind === kind).sort((a, b) => Number(b.link_status === 'suggested') - Number(a.link_status === 'suggested'));
  const confirm = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { link_status: 'confirmed' }).then(() => { toast('Linked to this screen'); reload(); });
  const unlink = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { screen_id: null }).then(() => { toast('Moved back to the research inbox'); reload(); });
  const add = () => api.post(`/api/v1/projects/${projectId}/insights`, { text, source_type: source, source_label: label || undefined, kind, screen_id: screenId })
    .then(() => { setText(''); setLabel(''); setAdding(false); setErr(''); toast('Note added'); reload(); }).catch((e) => setErr(e.message));
  const sources = kind === 'user' ? ['interview', 'survey', 'usability_test', 'review', 'support_ticket', 'other'] : ['competitor', 'report', 'other'];
  const count = (k: string) => items.filter((i) => i.kind === k).length;
  return (
    <section className="card">
      <div className="card-h">
        <div><h2>Research</h2><div className="sub">What users and the market say about this screen</div></div>
        <button className="btn s" onClick={() => setAdding(!adding)}><Icon name={adding ? 'x' : 'plus'} size={14} />{adding ? 'Cancel' : 'Add note'}</button>
      </div>
      <div className="card-b stack" style={{ gap: 14 }}>
        <div className="seg" role="group" aria-label="Research type" style={{ alignSelf: 'flex-start' }}>
          <button className={kind === 'user' ? 'on' : ''} onClick={() => setKind('user')}>User research <span className="c">{count('user')}</span></button>
          <button className={kind === 'market' ? 'on' : ''} onClick={() => setKind('market')}>Market research <span className="c">{count('market')}</span></button>
        </div>
        {adding && (
          <div className="stack" style={{ gap: 8, padding: 14, background: 'var(--sunken)', borderRadius: 10 }}>
            <textarea aria-label="Note" autoFocus placeholder={kind === 'user' ? 'What did the user say or do?' : 'What did you learn about competitors or the market?'} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <select aria-label="Source type" value={source} onChange={(e) => setSource(e.target.value)}>{sources.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}</select>
              <input aria-label="Source" placeholder="Source, e.g. Interview P4" value={label} onChange={(e) => setLabel(e.target.value)} className="grow" />
              <button className="btn pri s" disabled={text.trim().length < 3} onClick={add}>Save note</button>
            </div>
            {err && <div className="err">{err}</div>}
          </div>
        )}
        {shown.length === 0 && !adding && (
          <p className="t2 sm">No {kind} research on this screen yet. Add a note, or import a CSV on the <Link to="/research">Research</Link> page.</p>
        )}
        <div className="notes">
          {shown.map((i) => (
            <div className={`note ${i.link_status === 'suggested' ? 'sug' : ''}`} key={i.id}>
              <q>{i.text}</q>
              {i.link_status === 'suggested' && i.link_reason && <div className="why">Suggested match: {fmtReason(i.link_reason)}</div>}
              <div className="foot">
                <span className="src-ic"><Icon name={SOURCE_ICON[i.source_type] ?? 'quote'} size={13} />{SOURCE_LABELS[i.source_type] ?? i.source_type}{i.source_label ? ` · ${i.source_label}` : ''}</span>
                <span className="grow" />
                {i.link_status === 'suggested' ? (
                  <>
                    <button className="btn s ghost" onClick={() => unlink(i)}>Not this screen</button>
                    <button className="btn s pri" onClick={() => confirm(i)}><Icon name="check" size={14} />Confirm</button>
                  </>
                ) : (
                  <span className="badge good"><Icon name="check" size={11} />Linked</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const figmaEmbedUrl = (url: string) => `https://www.figma.com/embed?embed_host=smartdesign&url=${encodeURIComponent(url)}`;

function FigmaEmbed({ design }: { design: Design }) {
  return (
    <div>
      <iframe className="figma" title={`Figma design: ${design.label}`} src={figmaEmbedUrl(design.figma_url)} allowFullScreen />
      <div className="viewer-foot"><span>{design.label} · Figma</span><a className="btn s ghost" href={design.figma_url} target="_blank" rel="noreferrer">Open in Figma <Icon name="ext" size={13} /></a></div>
    </div>
  );
}

function Iterations({ designs, hypotheses, screenId, reload, onShow }: { designs: Design[]; hypotheses: Hypothesis[]; screenId: string; reload: () => void; onShow: (id: string) => void }) {
  const [statement, setStatement] = useState(''); const [expected, setExpected] = useState(''); const [designId, setDesignId] = useState('');
  const [label, setLabel] = useState(''); const [url, setUrl] = useState('');
  const [err, setErr] = useState(''); const [dErr, setDErr] = useState('');
  const [showForm, setShowForm] = useState(hypotheses.length === 0);
  const add = () => api.post(`/api/v1/screens/${screenId}/hypotheses`, { statement, expected: expected || undefined, design_id: designId || undefined })
    .then(() => { setStatement(''); setExpected(''); setDesignId(''); setErr(''); setShowForm(false); toast('Hypothesis added'); reload(); }).catch((e) => setErr(e.message));
  const addDesign = () => api.post(`/api/v1/screens/${screenId}/designs`, { label, figma_url: url })
    .then(() => { setLabel(''); setUrl(''); setDErr(''); toast('Figma frame linked'); reload(); }).catch((e) => setDErr(e.message));
  const setStatus = (h: Hypothesis, status: Hypothesis['status']) => api.patch(`/api/v1/hypotheses/${h.id}`, { status }).then(() => { toast(status === 'shipped' ? 'Marked as shipped: measuring from today' : 'Updated'); reload(); });
  const linkDesign = (h: Hypothesis, id: string) => api.patch(`/api/v1/hypotheses/${h.id}`, { design_id: id || null }).then(reload);

  return (
    <section className="card">
      <div className="card-h">
        <div><h2 className="row" style={{ gap: 8 }}><Icon name="bulb" size={16} />Next iteration</h2><div className="sub">Hypothesis → design → ship → measure the exit rate</div></div>
        {!showForm && <button className="btn s" onClick={() => setShowForm(true)}><Icon name="plus" size={14} />New hypothesis</button>}
      </div>
      <div className="card-b stack" style={{ gap: 14 }}>
        {hypotheses.map((h) => {
          const ds = designs.find((x) => x.id === h.design_id);
          const m = h.measurement;
          const better = m?.after.sessions && m.after.exit_rate != null && m.before.exit_rate != null ? m.after.exit_rate < m.before.exit_rate : null;
          return (
            <div key={h.id} className="iter">
              <div className="row between" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><b style={{ fontWeight: 600 }}>{h.statement}</b>{h.expected && <div className="sm t2" style={{ marginTop: 2 }}>Goal: {h.expected}</div>}</div>
                <span className={`badge ${h.status === 'shipped' ? 'good' : 'brand'}`}>{h.status === 'shipped' ? 'Shipped' : h.status === 'designing' ? 'Designing' : 'Idea'}</span>
              </div>
              <div className="steps">
                <div className="step done"><b><span className="chk"><Icon name="check" size={11} /></span>Hypothesis</b>{new Date(h.created_at).toLocaleDateString()}</div>
                <div className={`step ${ds ? 'done' : ''}`}>
                  <b><span className="chk">{ds && <Icon name="check" size={11} />}</span>Design</b>
                  {ds ? <a href="#" onClick={(e) => { e.preventDefault(); onShow(ds.id); }}>{ds.label}</a>
                    : designs.length ? (
                      <select aria-label="Link a design" value="" onChange={(e) => linkDesign(h, e.target.value)} style={{ minHeight: 28, padding: '2px 6px', fontSize: 12, width: '100%' }}>
                        <option value="">Link a frame…</option>{designs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                      </select>
                    ) : 'Link a Figma frame below'}
                </div>
                <div className={`step ${h.status === 'shipped' ? 'done' : ''}`}><b><span className="chk">{h.status === 'shipped' && <Icon name="check" size={11} />}</span>Shipped</b>{h.shipped_at ? new Date(h.shipped_at).toLocaleDateString() : 'Not yet'}</div>
                <div className={`step ${m?.after.sessions ? 'done' : ''}`}>
                  <b><span className="chk">{m?.after.sessions ? <Icon name="check" size={11} /> : null}</span>Result</b>
                  {m ? (m.after.sessions ? <span className="result">{m.before.exit_rate ?? '–'}% → <span className={better ? 'good' : 'crit'}>{m.after.exit_rate}%</span></span> : 'Collecting data…') : 'After release'}
                </div>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                {h.status !== 'shipped'
                  ? <button className="btn s" onClick={() => setStatus(h, 'shipped')}><Icon name="flag" size={13} />Mark as shipped today</button>
                  : <button className="btn s ghost" onClick={() => setStatus(h, 'designing')}>Undo shipped</button>}
                {m && <span className="xs t3">Compares the exit rate {m.window_days} days before and after release.</span>}
              </div>
            </div>
          );
        })}

        {showForm && (
          <div className="stack" style={{ gap: 10, padding: 14, background: 'var(--sunken)', borderRadius: 10 }}>
            <label className="field">Hypothesis
              <textarea placeholder="If we move Pay above the fold on mobile, fewer people will leave, because most never scroll to it." value={statement} onChange={(e) => setStatement(e.target.value)} />
            </label>
            <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
              <label className="field grow">Goal<input placeholder="e.g. exit rate under 25%" value={expected} onChange={(e) => setExpected(e.target.value)} /></label>
              <label className="field">Design
                <select value={designId} onChange={(e) => setDesignId(e.target.value)}>
                  <option value="">None yet</option>{designs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                </select>
              </label>
            </div>
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              {hypotheses.length > 0 && <button className="btn s ghost" onClick={() => setShowForm(false)}>Cancel</button>}
              <button className="btn s pri" disabled={statement.trim().length < 5} onClick={add}>Add hypothesis</button>
            </div>
            {err && <div className="err">{err}</div>}
          </div>
        )}

        <div>
          <h3 style={{ marginBottom: 6 }}>Designs for this screen</h3>
          {designs.map((x) => (
            <div key={x.id} className="design-row">
              <span className="fig-ic"><Icon name="figma" size={16} /></span>
              <div className="grow"><div style={{ fontWeight: 550 }}>{x.label}</div><div className="xs t3">Linked {new Date(x.created_at).toLocaleDateString()}</div></div>
              <button className="btn s" onClick={() => onShow(x.id)}>Compare with live</button>
              <button className="btn s ghost danger" aria-label={`Remove ${x.label}`} onClick={() => api.del(`/api/v1/designs/${x.id}`).then(() => { toast('Design removed'); reload(); })}><Icon name="trash" size={14} /></button>
            </div>
          ))}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <input aria-label="Design name" placeholder="Name, e.g. Payment v2" value={label} onChange={(e) => setLabel(e.target.value)} style={{ width: 170 }} />
            <input aria-label="Figma link" placeholder="Paste a Figma frame link" value={url} onChange={(e) => setUrl(e.target.value)} className="grow" />
            <button className="btn s" disabled={!label || !url} onClick={addDesign}><Icon name="figma" size={14} />Link frame</button>
          </div>
          {dErr && <div className="err" style={{ marginTop: 6 }}>{dErr}</div>}
        </div>
      </div>
    </section>
  );
}
