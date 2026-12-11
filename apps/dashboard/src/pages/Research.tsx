import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, SOURCE_LABELS, type Insight, type ScreenRow } from '../api';
import { useProject } from '../App';

type Filter = 'all' | 'unlinked' | 'suggested' | 'confirmed';

export default function Research() {
  const { project, days } = useProject();
  const [items, setItems] = useState<Insight[]>([]);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [msg, setMsg] = useState('');
  const [text, setText] = useState(''); const [source, setSource] = useState('interview'); const [label, setLabel] = useState('');

  const load = () => { if (project) api.get<Insight[]>(`/api/v1/projects/${project.id}/insights`).then(setItems); };
  useEffect(() => {
    load();
    if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens);
  }, [project?.id]);

  const importCsv = async (file: File) => {
    try {
      const r = await api.csv<{ imported: number; suggested: number; skipped_lines: number[] }>(`/api/v1/projects/${project!.id}/insights/import`, await file.text());
      setMsg(`Imported ${r.imported} notes; ${r.suggested} were matched to a screen and need your review.${r.skipped_lines.length ? ` Skipped lines: ${r.skipped_lines.join(', ')}.` : ''}`);
      load();
    } catch (e) { setMsg((e as Error).message); }
  };
  const add = () => api.post(`/api/v1/projects/${project!.id}/insights`, { text, source_type: source, source_label: label || undefined })
    .then(() => { setText(''); setLabel(''); load(); }).catch((e) => setMsg(e.message));
  const relink = (i: Insight, screen_id: string) => api.patch(`/api/v1/insights/${i.id}`, { screen_id: screen_id || null }).then(load);
  const confirm = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { link_status: 'confirmed' }).then(load);
  const shown = items.filter((i) => filter === 'all' || i.link_status === filter);
  const count = (f: Filter) => items.filter((i) => f === 'all' || i.link_status === f).length;

  return (
    <main className="page stack">
      <div>
        <h1>Research</h1>
        <p className="muted" style={{ margin: '6px 0 0', maxWidth: 720 }}>Interviews, surveys, usability tests, reviews, tickets and market notes. Each note is matched to the screen it talks about, and a person confirms the match. Confirmed notes appear in that screen’s workspace.</p>
      </div>
      <div className="grid2">
        <section className="card stack" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>Add a note</h2>
          <textarea aria-label="Note" placeholder="Paste a quote or finding" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row" style={{ gap: 8 }}>
            <select aria-label="Source type" value={source} onChange={(e) => setSource(e.target.value)}>{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input aria-label="Source" placeholder="Source, e.g. Interview P4" value={label} onChange={(e) => setLabel(e.target.value)} style={{ flex: 1 }} />
            <button className="btn pri sm" disabled={text.trim().length < 3} onClick={add}>Save</button>
          </div>
        </section>
        <section className="card stack" style={{ gap: 8 }}>
          <h2 style={{ margin: 0 }}>Import a CSV</h2>
          <p className="muted small" style={{ margin: 0 }}>Columns: <code>text</code> (required), <code>source_type</code> (interview, survey, usability_test, review, support_ticket, competitor, report, other), <code>source_label</code>.</p>
          <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
          {msg && <div className="small">{msg}</div>}
        </section>
      </div>
      <section className="card">
        <div className="seg" role="group" aria-label="Filter" style={{ marginBottom: 12 }}>
          {(['all', 'suggested', 'unlinked', 'confirmed'] as const).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'all' ? 'All' : f === 'suggested' ? 'Needs review' : f[0].toUpperCase() + f.slice(1)} ({count(f)})</button>
          ))}
        </div>
        {shown.length === 0 ? <p className="muted">Nothing here.</p> : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead><tr><th>Note</th><th>Source</th><th style={{ width: 260 }}>Screen</th></tr></thead>
              <tbody>{shown.map((i) => (
                <tr key={i.id}>
                  <td>“{i.text}”{i.kind === 'market' && <> <span className="pill gray">Market</span></>}</td>
                  <td className="small">{SOURCE_LABELS[i.source_type] ?? i.source_type}<div className="muted">{i.source_label}</div></td>
                  <td>
                    <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                      <select aria-label="Linked screen" value={i.screen_id ?? ''} onChange={(e) => relink(i, e.target.value)} style={{ maxWidth: 170 }}>
                        <option value="">Not linked</option>{screens.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      {i.link_status === 'suggested' && <button className="btn sm pri" title={i.link_reason ?? ''} onClick={() => confirm(i)}>Confirm</button>}
                      {i.link_status === 'confirmed' && i.screen_id && <Link className="small" to={`/screens/${i.screen_id}`}>Open</Link>}
                    </div>
                    {i.link_status === 'suggested' && <div className="small org">Suggested: {i.link_reason}</div>}
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
