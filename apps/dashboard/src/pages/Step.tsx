import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, can, type Idea, type Note, type Platform, type StepDetail } from '../api';
import { useProduct } from '../App';
import { useLive, useLiveReload, useWhere } from '../live';
import Comments from '../components/Comments';
import { Avatars, Icon, PLATFORM_LABEL, RangePicker, SOURCE_ICON, fmtDay, fmtNum, fmtReason, readFile, sevOf, timeAgo, toast } from '../ui';

const SOURCES: [string, string][] = [['interview', 'Interview'], ['usability_test', 'Usability test'], ['survey', 'Survey'], ['review', 'App review'], ['support_ticket', 'Support ticket'], ['competitor', 'Competitor'], ['report', 'Report'], ['other', 'Other']];

export default function Step() {
  const { sid } = useParams() as { sid: string };
  const { product, days, setDays, to } = useProduct();
  const { presence } = useLive();
  const [d, setD] = useState<StepDetail | null>(null);
  const [err, setErr] = useState('');
  const [platform, setPlatform] = useState<Platform>(product.platforms[0] ?? 'android');
  const [search] = useSearchParams();
  const pathId = search.get('path') ?? '';
  const pq = pathId ? `?path=${pathId}` : '';
  useWhere(d ? `step:${sid}@${d.step.flow_id}` : `step:${sid}`);

  const load = () => api.get<StepDetail>(`/api/v2/steps/${sid}?days=${days}${pathId ? `&path=${pathId}` : ''}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { setD(null); load(); }, [sid, days, pathId]);
  useLiveReload([`step:${sid}`, ...(d ? [`flow:${d.step.flow_id}`] : [])], load);

  useEffect(() => { document.querySelector('.stepper a.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [d?.step.id]);

  // open on the platform that leaks most here
  useEffect(() => {
    if (!d) return;
    const has = new Set(d.screens.map((x) => x.platform));
    if (!has.has(platform) && has.size) setPlatform(product.platforms.find((p) => has.has(p)) ?? platform);
    const worst = d.per.filter((p) => p.platform !== 'all' && p.users && p.to_next !== null).sort((a, b) => (a.to_next ?? 100) - (b.to_next ?? 100))[0];
    if (worst) setPlatform(worst.platform as Platform);
  }, [d?.step.id]);

  if (err) return <main className="page"><div className="card empty">{err} <Link to={to('/')}>Back to flows</Link></div></main>;
  if (!d) return <main className="page"><div className="skel" style={{ height: 60 }} /><div className="skel" style={{ height: 480 }} /></main>;

  const editor = can(d.role, 'editor');
  const here = presence.filter((p) => p.where.some((w) => w.startsWith(`step:${sid}`)));
  const all = d.per.find((p) => p.platform === 'all');
  const leave = all?.to_next != null ? Math.round((100 - all.to_next) * 10) / 10 : null;

  return (
    <main className="page wide">
      <div className="ph">
        <div>
          <div className="eyebrow"><Link to={to('/')}>Flows</Link><Icon name="right" size={12} /><Link to={to(`/flows/${d.flow.id}${d.path ? `?path=${d.path.id}` : ''}`)}>{d.flow.name}</Link>{d.path && <><Icon name="right" size={12} />{d.path.name}</>}<Icon name="right" size={12} />Step {d.index + 1} of {d.steps.length}</div>
          <h1 className="row" style={{ gap: 12 }}>{d.step.name}<Avatars people={here} size={28} /></h1>
          {leave !== null && d.next && <p className="lede"><b className={sevOf(leave)}>{leave}%</b> of people on this screen never reach <b>{d.next.name}</b>{d.from && <> ({fmtDay(d.from)} – {fmtDay(d.to)})</>}.</p>}
        </div>
        <RangePicker days={days} setDays={setDays} />
      </div>

      <nav className="stepper" aria-label="Steps of this flow">
        {d.steps.map((s, i) => <Link key={s.id} to={to(`/steps/${s.id}${d.path ? `?path=${d.path.id}` : ''}`)} className={s.id === sid ? 'on' : ''} aria-current={s.id === sid ? 'page' : undefined}><span className="j-n">{i + 1}</span>{s.name}</Link>)}
      </nav>

      <div className="step-layout">
        <ScreenPanel d={d} platform={platform} setPlatform={setPlatform} editor={editor} onDone={load} />
        <div className="stack" style={{ minWidth: 0 }}>
          <Numbers d={d} />
          <Research d={d} editor={editor} onDone={load} />
          <Ideas d={d} editor={editor} onDone={load} />
          <Comments type="step" id={sid} title="Discussion" />
        </div>
      </div>
    </main>
  );
}

function AddState({ d, platform, onClose, onDone }: { d: StepDetail; platform: Platform; onClose: () => void; onDone: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [onlyPath, setOnlyPath] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('Images can be at most 8 MB'); return; }
    setBusy(true);
    try {
      const r = await api.post<{ id: string }>(`/api/v2/steps/${d.step.id}/screens`, { platform, title: title.trim(), image: await readFile(file, 'dataUrl'), path_id: onlyPath && d.path ? d.path.id : null });
      toast('Screen added'); onDone(r.id);
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="card inset stack" style={{ gap: 10 }}>
      <b className="sm">Add another screen to “{d.step.name}”</b>
      <input placeholder="What is it? e.g. PAN mismatch error, OTP sheet" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Screen title" autoFocus />
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Image" />
      {d.path && <label className="check xs"><input type="checkbox" checked={onlyPath} onChange={(e) => setOnlyPath(e.target.checked)} /><span>Only on the path “{d.path.name}”</span></label>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn s" onClick={onClose}>Cancel</button>
        <button className="btn pri s" disabled={!file || !title.trim() || busy} onClick={save}>{busy ? 'Uploading…' : 'Add screen'}</button>
      </div>
    </div>
  );
}

function ScreenPanel({ d, platform, setPlatform, editor, onDone }: { d: StepDetail; platform: Platform; setPlatform: (p: Platform) => void; editor: boolean; onDone: () => void }) {
  const { product } = useProduct();
  const list = d.screens.filter((s) => s.platform === platform).sort((a, b) => a.position - b.position).filter((s, i) => i === 0 || !s.path_id || s.path_id === d.path?.id);
  const [pick, setPick] = useState<string | null>(null);
  useEffect(() => { setPick(null); }, [d.step.id, platform]);
  const main = list[0];
  const shot = list.find((s) => s.id === pick) ?? main;
  const isState = !!shot && shot !== main;
  const [addingState, setAddingState] = useState(false);
  const [figma, setFigma] = useState(shot?.figma_url ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setFigma(shot?.figma_url ?? ''); }, [shot?.figma_url, platform]);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast('Images can be at most 8 MB'); return; }
    setBusy(true);
    try { await api.put(`/api/v2/steps/${d.step.id}/screens/${platform}`, { image: await readFile(f, 'dataUrl') }); toast('Screen uploaded'); onDone(); }
    catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const saveFigma = async () => {
    try { await api.put(`/api/v2/steps/${d.step.id}/screens/${platform}`, { figma_url: figma.trim() || null }); toast(figma.trim() ? 'Figma link saved' : 'Figma link removed'); onDone(); }
    catch (e) { toast((e as Error).message); }
  };
  const removeState = async () => {
    if (!shot || !isState || !confirm(`Remove the screen “${shot.title || 'Untitled state'}”?`)) return;
    try { await api.del(`/api/v2/screens/${shot.id}`); toast('Screen removed'); setPick(null); onDone(); } catch (e) { toast((e as Error).message); }
  };
  const p = d.per.find((x) => x.platform === platform);
  return (
    <section className="card screen-panel">
      <div className="viewer-tools">
        <div className="seg" role="tablist" aria-label="Platform">
          {product.platforms.map((pl) => <button key={pl} role="tab" aria-selected={pl === platform} className={pl === platform ? 'on' : ''} onClick={() => setPlatform(pl)}>{PLATFORM_LABEL[pl]}</button>)}
        </div>
        {p && p.to_next !== null && p.users > 0 && <span className={`badge ${sevOf(100 - p.to_next)}`}>{Math.round((100 - p.to_next) * 10) / 10}% leave here</span>}
      </div>
      <div className="stage" onDragOver={(e) => editor && e.preventDefault()} onDrop={(e) => { if (!editor) return; e.preventDefault(); upload(e.dataTransfer.files[0]); }}>
        {shot?.image_file ? (
          <div className={`viewer ${platform === 'web' ? 'desktop' : 'mobile'}`}><img src={`/uploads/${shot.image_file}`} alt={`${d.step.name} on ${PLATFORM_LABEL[platform]}`} /></div>
        ) : (
          <label className={`drop big${editor ? '' : ' ro'}`}>
            {editor && <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => upload(e.target.files?.[0])} />}
            <Icon name="image" size={26} />
            <b>No {PLATFORM_LABEL[platform]} screen yet</b>
            {editor && <span className="xs">Drop a screenshot or an export from Figma here, or click to choose (PNG or JPG, up to 8 MB)</span>}
          </label>
        )}
      </div>
      <div className="viewer-foot stack" style={{ gap: 8, alignItems: 'stretch' }}>
        {(list.length > 1 || (editor && main)) && (
          <div className="states" aria-label="Screens of this step">
            {list.map((s, i) => (
              <button key={s.id} className={s === shot ? 'on' : ''} onClick={() => setPick(s.id)} title={s.title ?? ''}>
                {s.image_file ? <img src={`/uploads/${s.image_file}`} alt="" /> : <span className="ph-img"><Icon name="image" size={14} /></span>}
                <span>{i === 0 ? 'Main' : s.title || `State ${i}`}</span>
              </button>
            ))}
            {editor && main && <button className="add" onClick={() => setAddingState(true)}><span className="ph-img"><Icon name="plus" size={16} /></span><span>Add state</span></button>}
          </div>
        )}
        {isState && <div className="row xs t2" style={{ gap: 8 }}><b>{shot!.title || 'Untitled state'}</b><span className="t3">Another screen of this step, such as an error or a sheet</span>{editor && <button className="btn ghost s danger" style={{ marginLeft: 'auto' }} onClick={removeState}><Icon name="trash" size={13} />Remove</button>}</div>}
        {addingState && <AddState d={d} platform={platform} onClose={() => setAddingState(false)} onDone={(id) => { setAddingState(false); onDone(); setPick(id); }} />}
        {editor && shot?.image_file && !isState && (
          <label className="btn s" style={{ alignSelf: 'flex-start' }}>
            <input type="file" hidden accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => upload(e.target.files?.[0])} />
            <Icon name="upload" size={14} />{busy ? 'Uploading…' : 'Replace screen'}
          </label>
        )}
        {!isState && <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <Icon name="figma" />
          {editor ? <>
            <input className="grow" placeholder="Link to the Figma frame" value={figma} onChange={(e) => setFigma(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveFigma()} aria-label="Figma link" />
            {figma !== (shot?.figma_url ?? '') && <button className="btn s" onClick={saveFigma}>Save</button>}
          </> : <span className="grow t3 sm">{shot?.figma_url ? 'Figma frame linked' : 'No Figma link'}</span>}
          {shot?.figma_url && <a className="btn s" href={shot.figma_url} target="_blank" rel="noreferrer">Open<Icon name="ext" size={13} /></a>}
        </div>}
        {shot?.updated_at && <span className="xs t3">Updated {timeAgo(shot.updated_at)}</span>}
      </div>
    </section>
  );
}

function Numbers({ d }: { d: StepDetail }) {
  const rows = d.per.filter((p) => p.platform === 'all' || p.users > 0);
  if (!rows.some((r) => r.users)) return <section className="card pad t2 sm"><Icon name="table" /> No numbers for this step yet. Import them on the flow page.</section>;
  return (
    <section className="card">
      <div className="card-h"><div><h2>Numbers</h2><div className="sub">Unique users, {fmtDay(d.from)} – {fmtDay(d.to)}</div></div></div>
      <div className="card-b table-wrap">
        <table className="els cmp">
          <thead><tr><th>Platform</th><th className="n">Users here</th><th className="n">Of all who started</th>{d.index > 0 && <th className="n">Came from previous</th>}{d.next && <th className="n">Leave here</th>}</tr></thead>
          <tbody>{rows.map((p) => {
            const lv = p.to_next !== null ? Math.round((100 - p.to_next) * 10) / 10 : null;
            return (
              <tr key={p.platform} className={p.platform === 'all' ? 'tot' : ''}>
                <td>{PLATFORM_LABEL[p.platform]}</td>
                <td className="n">{fmtNum(p.users)}</td>
                <td className="n">{p.pct}%</td>
                {d.index > 0 && <td className="n">{p.reached_from_prev ?? '–'}%</td>}
                {d.next && <td className={`n ${lv !== null && sevOf(lv) !== 'good' ? sevOf(lv) : ''}`}><b>{lv ?? '–'}%</b></td>}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </section>
  );
}

function Research({ d, editor, onDone }: { d: StepDetail; editor: boolean; onDone: () => void }) {
  const { product, to } = useProduct();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState(''); const [src, setSrc] = useState('interview'); const [label, setLabel] = useState('');
  const confirmed = d.notes.filter((n) => n.status === 'confirmed'), suggested = d.notes.filter((n) => n.status === 'suggested');
  const act = async (n: Note, status: 'confirmed' | 'unlinked') => { await api.patch(`/api/v2/notes/${n.id}`, status === 'unlinked' ? { step_id: null } : { status }); onDone(); };
  const add = async () => {
    try {
      await api.post(`/api/v2/products/${product.id}/notes`, { text, source_type: src, source_label: label || undefined, kind: ['competitor', 'report'].includes(src) ? 'market' : 'user', step_id: d.step.id });
      setText(''); setLabel(''); setAdding(false); toast('Note added'); onDone();
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <section className="card">
      <div className="card-h">
        <div><h2>What research says</h2><div className="sub">{confirmed.length} {confirmed.length === 1 ? "note" : "notes"}{suggested.length ? ` · ${suggested.length} suggested` : ''} · <Link to={to('/research')}>all research</Link></div></div>
        {editor && <button className="btn s" onClick={() => setAdding(!adding)}><Icon name="plus" size={14} />Add note</button>}
      </div>
      <div className="card-b notes">
        {adding && (
          <div className="note stack" style={{ gap: 8 }}>
            <textarea autoFocus placeholder="Paste a quote or finding about this screen" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Source">{SOURCES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input className="grow" placeholder="Source, e.g. Interview P3" value={label} onChange={(e) => setLabel(e.target.value)} />
              <button className="btn pri s" disabled={text.trim().length < 3} onClick={add}>Save</button>
            </div>
          </div>
        )}
        {d.notes.length === 0 && !adding && <p className="t3 sm">No research linked to this step yet. Add notes here or on the Research page; SmartDesign suggests the step for each note.</p>}
        {[...suggested, ...confirmed].map((n) => (
          <div key={n.id} className={`note${n.status === 'suggested' ? ' sug' : ''}`}>
            <q>{n.text}</q>
            {n.status === 'suggested' && <div className="why"><Icon name="sparkle" size={12} /> Suggested: {fmtReason(n.reason)}</div>}
            <div className="foot">
              <span className="src-ic"><Icon name={SOURCE_ICON[n.source_type] ?? 'quote'} size={13} />{n.source_label ?? n.source_type}</span>
              {n.kind === 'market' && <span className="badge outline">Market</span>}
              {editor && n.status === 'suggested' && <span className="row" style={{ gap: 6, marginLeft: 'auto' }}><button className="btn s" onClick={() => act(n, 'confirmed')}><Icon name="check" size={13} />Belongs here</button><button className="btn ghost s" onClick={() => act(n, 'unlinked')}>Not this step</button></span>}
              {editor && n.status === 'confirmed' && <button className="btn ghost s" style={{ marginLeft: 'auto' }} onClick={() => act(n, 'unlinked')}>Unlink</button>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const STAGES: Idea['status'][] = ['idea', 'designing', 'shipped'];
const STAGE_LABEL = { idea: 'Idea', designing: 'Designing', shipped: 'Shipped' };

function Ideas({ d, editor, onDone }: { d: StepDetail; editor: boolean; onDone: () => void }) {
  const [adding, setAdding] = useState(false);
  const [statement, setStatement] = useState(''); const [expected, setExpected] = useState(''); const [figma, setFigma] = useState('');
  const add = async () => {
    try {
      await api.post(`/api/v2/steps/${d.step.id}/ideas`, { statement, expected: expected || undefined, figma_url: figma || undefined });
      setStatement(''); setExpected(''); setFigma(''); setAdding(false); toast('Idea added'); onDone();
    } catch (e) { toast((e as Error).message); }
  };
  const move = async (h: Idea, status: Idea['status']) => {
    let shipped_at: string | undefined;
    if (status === 'shipped') {
      const v = prompt('Which day did it ship? (YYYY-MM-DD)', new Date().toISOString().slice(0, 10));
      if (!v) return; shipped_at = v;
    }
    try { await api.patch(`/api/v2/ideas/${h.id}`, { status, shipped_at }); onDone(); } catch (e) { toast((e as Error).message); }
  };
  return (
    <section className="card">
      <div className="card-h">
        <div><h2>Ideas</h2><div className="sub">What the team wants to change here, and what happened after it shipped</div></div>
        {editor && <button className="btn s" onClick={() => setAdding(!adding)}><Icon name="bulb" size={14} />New idea</button>}
      </div>
      <div className="card-b stack" style={{ gap: 12 }}>
        {adding && (
          <div className="iter stack" style={{ gap: 8 }}>
            <textarea autoFocus placeholder="If we …, more people will …, because …" value={statement} onChange={(e) => setStatement(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <input className="grow" placeholder="Expected result, e.g. drop under 20%" value={expected} onChange={(e) => setExpected(e.target.value)} />
              <input className="grow" placeholder="Figma link (optional)" value={figma} onChange={(e) => setFigma(e.target.value)} />
              <button className="btn pri s" disabled={statement.trim().length < 5} onClick={add}>Save</button>
            </div>
          </div>
        )}
        {d.ideas.length === 0 && !adding && <p className="t3 sm">No ideas yet.</p>}
        {d.ideas.map((h) => (
          <div key={h.id} className="iter">
            <div className="row between" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
              <p style={{ lineHeight: 1.5 }}>{h.statement}</p>
              {editor && <button className="btn ghost s icon-only" aria-label="Delete idea" onClick={async () => { if (confirm('Delete this idea?')) { await api.del(`/api/v2/ideas/${h.id}`); onDone(); } }}><Icon name="trash" size={13} /></button>}
            </div>
            <div className="row xs t2" style={{ gap: 10, marginTop: 6 }}>
              {h.expected && <span><Icon name="target" size={12} /> {h.expected}</span>}
              {h.figma_url && <a href={h.figma_url} target="_blank" rel="noreferrer"><Icon name="figma" size={12} /> Design</a>}
              <span className="t3">{h.author ?? ''} · {timeAgo(h.created_at)}</span>
            </div>
            <div className="pipeline">
              {STAGES.map((s, i) => {
                const done = STAGES.indexOf(h.status) >= i;
                return (
                  <button key={s} className={`stage-pill${done ? ' done' : ''}${h.status === s ? ' cur' : ''}`} disabled={!editor || h.status === s} onClick={() => move(h, s)}>
                    {done ? <Icon name="check" size={12} /> : <span className="dotx" />}{STAGE_LABEL[s]}{s === 'shipped' && h.shipped_at ? ` ${fmtDay(h.shipped_at)}` : ''}
                  </button>
                );
              })}
            </div>
            {h.measurement && <Result m={h.measurement} />}
          </div>
        ))}
      </div>
    </section>
  );
}

function Result({ m }: { m: NonNullable<Idea['measurement']> }) {
  if (!m.before && !m.after) return null;
  if (m.days_after < 3) return <p className="xs t3" style={{ marginTop: 10 }}>Shipped {m.days_after} day{m.days_after === 1 ? '' : 's'} ago. The before/after comparison appears after 3 days.</p>;
  return (
    <div className="result-box">
      <div className="xs t2" style={{ marginBottom: 6 }}>Reached {m.next}: {m.window_days} days before vs {m.days_after} days after shipping</div>
      {m.by_platform.map((r) => {
        if (!r.before || !r.after) return null;
        const diff = Math.round((r.after.rate - r.before.rate) * 10) / 10;
        return (
          <div key={r.platform} className={`res-row${r.platform === 'all' ? ' tot' : ''}`}>
            <span>{PLATFORM_LABEL[r.platform]}</span>
            <span className="num t2">{r.before.rate}%</span><Icon name="arrow" size={12} /><span className="num"><b>{r.after.rate}%</b></span>
            <span className={`num ${diff >= 0.5 ? 'good' : diff <= -0.5 ? 'crit' : 't3'}`}>{diff > 0 ? '+' : ''}{diff} pts</span>
          </div>
        );
      })}
      <div className="xs t3" style={{ marginTop: 6 }}>A simple before/after comparison: seasonality or other releases can also move these numbers.</div>
    </div>
  );
}
