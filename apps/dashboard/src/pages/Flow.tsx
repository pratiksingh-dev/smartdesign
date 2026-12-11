import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, can, type FlowDetail, type Platform } from '../api';
import { useProduct } from '../App';
import { useLive, useLiveReload, useWhere } from '../live';
import Comments from '../components/Comments';
import ImportDialog from '../components/ImportDialog';
import Trend from '../components/Trend';
import { Avatars, Empty, Icon, Modal, PLATFORM_LABEL, RangePicker, fmtDay, fmtNum, sevOf, timeAgo, toast } from '../ui';

export default function Flow() {
  const { fid } = useParams() as { fid: string };
  const { product, days, setDays, to } = useProduct();
  const { presence } = useLive();
  const [platform, setPlatform] = useState<'all' | Platform>('all');
  const [d, setD] = useState<FlowDetail | null>(null);
  const [err, setErr] = useState('');
  const [importing, setImporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const nav = useNavigate();
  useWhere(`flow:${fid}`);

  const load = () => api.get<FlowDetail>(`/api/v2/flows/${fid}?days=${days}&platform=${platform}`).then((x) => { setD(x); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { setD(null); load(); }, [fid, days, platform]);
  useLiveReload([`flow:${fid}`], load);

  if (err) return <main className="page"><div className="card empty">{err} <Link to={to('/')}>Back to flows</Link></div></main>;
  if (!d) return <main className="page"><div className="skel" style={{ height: 60 }} /><div className="skel" style={{ height: 380 }} /></main>;

  const funnel = d.funnels.find((f) => f.platform === platform) ?? d.funnels[0];
  const editor = can(d.role, 'editor');
  const here = presence.filter((p) => p.where.includes(`flow:${fid}`));
  const leaveAt = (i: number) => funnel?.steps[i + 1]?.dropFromPrev ?? null; // share of people on step i who never reach i+1
  const worstI = funnel ? funnel.steps.slice(0, -1).reduce((w, _, i) => ((leaveAt(i) ?? 0) > (leaveAt(w) ?? 0) ? i : w), 0) : -1;
  const shotFor = (s: FlowDetail['steps'][number]) => {
    const want = platform === 'all' ? (product.platforms[0] ?? 'android') : platform;
    return s.screens.find((x) => x.platform === want && x.image_file) ?? s.screens.find((x) => x.image_file) ?? null;
  };
  const sync = async () => {
    setSyncing(true);
    try { const r = await api.post<{ days: number }>(`/api/v2/flows/${fid}/tableau/sync`, {}); toast(`Synced ${r.days} days from Tableau`); load(); }
    catch (e) { toast((e as Error).message); } finally { setSyncing(false); }
  };
  const delta = d.previous && funnel && platform === 'all' ? Math.round((funnel.conversion - d.previous.conversion) * 10) / 10 : null;

  return (
    <main className="page wide">
      <div className="ph">
        <div>
          <div className="eyebrow"><Link to={to('/')}>Flows</Link><Icon name="right" size={12} />{d.flow.area}</div>
          <h1 className="row" style={{ gap: 12 }}>{d.flow.name}<Avatars people={here} size={28} /></h1>
          {d.flow.description && <p className="lede">{d.flow.description}</p>}
        </div>
        <div className="row">
          {d.platforms.length > 1 && (
            <div className="seg" role="group" aria-label="Platform">
              {(['all', ...d.platforms] as const).map((p) => <button key={p} className={platform === p ? 'on' : ''} onClick={() => setPlatform(p)}>{p === 'all' ? 'All' : PLATFORM_LABEL[p]}</button>)}
            </div>
          )}
          <RangePicker days={days} setDays={setDays} />
          {editor && d.flow.tableau_view_id && <button className="btn" onClick={sync} disabled={syncing}><Icon name="refresh" />{syncing ? 'Syncing…' : 'Sync from Tableau'}</button>}
          {editor && <button className="btn pri" onClick={() => setImporting(true)}><Icon name="upload" />Add numbers</button>}
        </div>
      </div>

      <div className="flow-layout">
        <div className="stack" style={{ minWidth: 0 }}>
          <section className="card">
            <div className="card-h">
              <div>
                <h2>Journey</h2>
                <div className="sub">{d.anchor ? <>Unique users per step, {fmtDay(d.from)} – {fmtDay(d.to)}{platform !== 'all' && ` · ${PLATFORM_LABEL[platform]}`}</> : 'No numbers yet'}</div>
              </div>
              <div className="row">
                {funnel && d.anchor && <div style={{ textAlign: 'right' }}><div className="kpi num">{funnel.conversion}%</div><div className="xs t3">{delta === null ? 'complete the flow' : <span className={delta >= 0 ? 'good' : 'crit'}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} pts vs previous {days} days</span>}</div></div>}
                {editor && <button className="btn ghost s" onClick={() => setEditing(true)}><Icon name="edit" size={14} />Edit steps</button>}
              </div>
            </div>
            {d.steps.length === 0 ? (
              <Empty icon="flows" title="This flow has no steps yet">
                Add the funnel’s steps by hand, or import numbers: SmartDesign can create the steps from the file.
                {editor && <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn" onClick={() => setEditing(true)}>Add steps</button><button className="btn pri" onClick={() => setImporting(true)}>Import numbers</button></div>}
              </Empty>
            ) : (
              <div className="journey" role="list">
                {d.steps.map((s, i) => {
                  const fs = funnel?.steps[i];
                  const leave = i < d.steps.length - 1 ? leaveAt(i) : null;
                  const shot = shotFor(s);
                  return (
                    <div key={s.id} className="j-col" role="listitem">
                      <Link to={to(`/steps/${s.id}`)} className={`j-step${d.anchor && i === worstI && (leave ?? 0) > 0 ? ' leak' : ''}`}>
                        <div className="j-shot">
                          {shot ? <img src={`/uploads/${shot.image_file}`} alt={`${s.name} screen`} loading="lazy" /> : <span className="j-noshot"><Icon name="image" size={20} />{editor ? 'Add screen' : 'No screen'}</span>}
                          {presence.some((p) => p.where.includes(`step:${s.id}@${fid}`)) && <span className="j-here"><Avatars people={presence.filter((p) => p.where.includes(`step:${s.id}@${fid}`))} size={22} /></span>}
                        </div>
                        <div className="j-name"><span className="j-n">{i + 1}</span>{s.name}</div>
                        {fs && d.anchor ? <div className="j-num"><b className="num">{fmtNum(fs.users)}</b><span className="t3">{fs.pct}%</span></div> : <div className="j-num t3">–</div>}
                        <div className="j-badges">
                          {!!s.notes && <span title="Research notes"><Icon name="quote" size={12} />{s.notes}</span>}
                          {!!s.ideas && <span title="Ideas"><Icon name="bulb" size={12} />{s.ideas}</span>}
                          {!!s.comments && <span title="Open comments"><Icon name="chat" size={12} />{s.comments}</span>}
                        </div>
                      </Link>
                      {leave !== null && d.anchor && (
                        <div className={`j-drop ${sevOf(leave)}`} title={`${leave}% of people on ${s.name} never reach ${d.steps[i + 1].name}`}>
                          <span className="num">−{leave}%</span><Icon name="arrow" size={14} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {d.anchor && d.funnels.length > 2 && <PlatformCompare d={d} />}

          {d.anchor && (
            <section className="card">
              <div className="card-h"><div><h2>Conversion over time</h2><div className="sub">Share of people who start {d.steps[0]?.name} and reach {d.steps.at(-1)?.name}, per day{d.shipped.length > 0 && '. Markers show shipped ideas.'}</div></div></div>
              <div className="card-b"><Trend points={d.trend} markers={d.shipped.map((s) => ({ day: s.shipped_at.slice(0, 10), label: `${s.step}: ${s.statement}` }))} /></div>
            </section>
          )}

          <section className="card">
            <div className="card-h"><div><h2>Where the numbers come from</h2><div className="sub">{d.flow.tableau_view_id ? <>Linked to Tableau view <b>{d.flow.tableau_mapping?.view_name ?? d.flow.tableau_view_id}</b></> : 'Imported files and syncs'}</div></div></div>
            <div className="card-b">
              {d.imports.length === 0 ? <p className="t3 sm">Nothing imported yet.</p> : (
                <table className="els"><tbody>
                  {d.imports.map((im, i) => <tr key={i}><td><Icon name={im.source === 'tableau' ? 'table' : 'upload'} size={13} /> {im.source === 'tableau' ? 'Tableau' : im.source === 'demo' ? 'Sample data' : 'CSV'}{im.label && im.source !== 'demo' ? ` · ${im.label}` : ''}</td><td className="t3">{im.by ?? ''}</td><td className="n">{im.rows.toLocaleString()} rows</td><td className="n t3" style={{ width: 110 }}>{timeAgo(im.created_at)}</td></tr>)}
                </tbody></table>
              )}
              {editor && d.anchor && <button className="btn ghost s danger" style={{ marginTop: 10 }} onClick={async () => { if (confirm('Delete all imported numbers of this flow? Steps, screens and research stay.')) { await api.del(`/api/v2/flows/${fid}/metrics`); load(); } }}><Icon name="trash" size={13} />Clear numbers</button>}
            </div>
          </section>
        </div>

        <aside className="stack flow-aside">
          <Comments type="flow" id={fid} />
          {d.role === 'admin' && (
            <button className="btn ghost s danger" style={{ alignSelf: 'flex-start' }} onClick={async () => {
              if (!confirm(`Delete the flow “${d.flow.name}” with its steps, screens, numbers and ideas?`)) return;
              await api.del(`/api/v2/flows/${fid}`); toast('Flow deleted'); nav(to('/'));
            }}><Icon name="trash" size={13} />Delete flow</button>
          )}
        </aside>
      </div>

      {importing && <ImportDialog flowId={fid} hasSteps={d.steps.length > 0} savedView={d.flow.tableau_view_id} onClose={() => setImporting(false)} onDone={load} />}
      {editing && <EditSteps d={d} onClose={() => setEditing(false)} onDone={load} />}
    </main>
  );
}

function PlatformCompare({ d }: { d: FlowDetail }) {
  const plats = d.funnels.filter((f) => f.platform !== 'all');
  const all = d.funnels.find((f) => f.platform === 'all')!;
  return (
    <section className="card">
      <div className="card-h"><div><h2>By platform</h2><div className="sub">Share of people on each step who leave before the next one. Red means much worse than the overall rate.</div></div></div>
      <div className="card-b table-wrap">
        <table className="els cmp">
          <thead><tr><th>Step</th>{plats.map((p) => <th key={p.platform} className="n">{PLATFORM_LABEL[p.platform]}</th>)}<th className="n">All</th></tr></thead>
          <tbody>
            {d.steps.slice(0, -1).map((s, i) => {
              const base = all.steps[i + 1]?.dropFromPrev ?? 0;
              return (
                <tr key={s.id}>
                  <td>{s.name} <span className="t3">→ {d.steps[i + 1].name}</span></td>
                  {plats.map((p) => {
                    const v = p.steps[i + 1]?.dropFromPrev ?? 0;
                    const bad = v >= base + 8 && v >= 15;
                    return <td key={p.platform} className={`n${bad ? ' hot' : ''}`}>{p.steps[i]?.users ? `${v}%` : '–'}</td>;
                  })}
                  <td className="n t2">{base}%</td>
                </tr>
              );
            })}
            <tr className="tot"><td>Complete the flow</td>{plats.map((p) => <td key={p.platform} className="n"><b>{p.conversion}%</b></td>)}<td className="n"><b>{all.conversion}%</b></td></tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

function EditSteps({ d, onClose, onDone }: { d: FlowDetail; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState(d.steps.map((s) => ({ id: s.id as string | undefined, name: s.name, source_label: s.source_label ?? '' })));
  const [name, setName] = useState(d.flow.name); const [area, setArea] = useState(d.flow.area); const [desc, setDesc] = useState(d.flow.description ?? '');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const move = (i: number, by: number) => { const r = rows.slice(); const [x] = r.splice(i, 1); r.splice(i + by, 0, x); setRows(r); };
  const save = async () => {
    setBusy(true); setErr('');
    try {
      await api.patch(`/api/v2/flows/${d.flow.id}`, { name, area, description: desc || null });
      await api.put(`/api/v2/flows/${d.flow.id}/steps`, { steps: rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name.trim(), source_label: r.source_label.trim() || null })) });
      toast('Flow saved'); onDone(); onClose();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const removed = d.steps.filter((s) => !rows.some((r) => r.id === s.id));
  return (
    <Modal title="Edit flow" onClose={onClose} wide>
      <div className="stack">
        <div className="map-grid">
          <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="field">Area<input value={area} onChange={(e) => setArea(e.target.value)} /></label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>Description<input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What this journey is, from where to where" /></label>
        </div>
        <div className="field">Steps, in funnel order
          <span className="xs t3" style={{ fontWeight: 400 }}>“Name in Tableau” is the step label used in your data, if it differs from the name shown here.</span>
        </div>
        <div className="steps-edit">
          {rows.map((r, i) => (
            <div key={r.id ?? `new${i}`} className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <span className="j-n">{i + 1}</span>
              <input className="grow" aria-label={`Step ${i + 1} name`} value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className="grow" aria-label={`Step ${i + 1} name in Tableau`} placeholder="Name in Tableau (optional)" value={r.source_label} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, source_label: e.target.value } : x)))} />
              <button className="btn ghost s" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button className="btn ghost s" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button className="btn ghost s danger" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove step"><Icon name="x" size={14} /></button>
            </div>
          ))}
          <button className="btn s" style={{ alignSelf: 'flex-start' }} onClick={() => setRows([...rows, { id: undefined, name: '', source_label: '' }])}><Icon name="plus" size={14} />Add step</button>
        </div>
        {removed.length > 0 && <p className="warn sm">Removing {removed.map((s) => s.name).join(', ')} also deletes their screens, numbers, notes links and ideas.</p>}
        {err && <p className="err">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={busy} onClick={save}>Save</button></div>
      </div>
    </Modal>
  );
}
