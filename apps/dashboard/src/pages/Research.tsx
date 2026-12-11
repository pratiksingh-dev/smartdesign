import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, SOURCE_LABELS, type Insight, type ScreenRow } from '../api';
import { useProject } from '../App';
import { fmtReason, Icon, SOURCE_ICON, toast } from '../ui';

type Filter = 'all' | 'suggested' | 'unlinked' | 'confirmed';
const FILTERS: [Filter, string][] = [['suggested', 'Needs review'], ['unlinked', 'Not linked'], ['confirmed', 'Linked'], ['all', 'All']];

export default function Research() {
  const { project, days, setToReview } = useProject();
  const [items, setItems] = useState<Insight[] | null>(null);
  const [screens, setScreens] = useState<ScreenRow[]>([]);
  const [filter, setFilter] = useState<Filter | null>(null);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState(''); const [source, setSource] = useState('interview'); const [label, setLabel] = useState('');
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const load = () => {
    if (!project) return;
    api.get<Insight[]>(`/api/v1/projects/${project.id}/insights`).then((r) => {
      setItems(r);
      setToReview(r.filter((i) => i.link_status === 'suggested').length);
    });
  };
  useEffect(() => {
    load();
    if (project) api.get<ScreenRow[]>(`/api/v1/projects/${project.id}/screens?days=${days}`).then(setScreens);
  }, [project?.id]);

  const importCsv = async (f: File) => {
    try {
      const r = await api.csv<{ imported: number; suggested: number; skipped_lines: number[] }>(`/api/v1/projects/${project!.id}/insights/import`, await f.text());
      setMsg({ ok: true, text: `Imported ${r.imported} notes. ${r.suggested} were matched to a screen and wait for your review.${r.skipped_lines.length ? ` Skipped lines: ${r.skipped_lines.join(', ')}.` : ''}` });
      setFilter('suggested');
      load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    if (file.current) file.current.value = '';
  };
  const kindOf = (s: string) => (s === 'competitor' || s === 'report' ? 'market' : 'user');
  const add = () => api.post(`/api/v1/projects/${project!.id}/insights`, { text, source_type: source, source_label: label || undefined, kind: kindOf(source) })
    .then((r) => {
      const i = r as Insight;
      setText(''); setLabel('');
      toast(i.link_status === 'suggested' ? 'Note saved and matched to a screen: review it below' : 'Note saved');
      load();
    }).catch((e) => setMsg({ ok: false, text: e.message }));
  const relink = (i: Insight, screen_id: string) => api.patch(`/api/v1/insights/${i.id}`, screen_id ? { screen_id, link_status: 'confirmed' } : { screen_id: null })
    .then(() => { toast(screen_id ? 'Linked' : 'Unlinked'); load(); });
  const confirm = (i: Insight) => api.patch(`/api/v1/insights/${i.id}`, { link_status: 'confirmed' }).then(() => { toast('Linked to screen'); load(); });
  const remove = (i: Insight) => { if (window.confirm('Delete this note?')) api.del(`/api/v1/insights/${i.id}`).then(() => { toast('Note deleted'); load(); }); };

  const all = items ?? [];
  const count = (f: Filter) => all.filter((i) => f === 'all' || i.link_status === f).length;
  const active: Filter = filter ?? (count('suggested') ? 'suggested' : 'all');
  const shown = all.filter((i) => (active === 'all' || i.link_status === active) && (!q || i.text.toLowerCase().includes(q.toLowerCase())));

  return (
    <main className="page">
      <div className="ph">
        <div>
          <div className="eyebrow">{project!.client_name} · {project!.name}</div>
          <h1>Research</h1>
          <p className="lede">Interviews, surveys, usability tests, reviews, tickets and market notes. SmartDesign suggests the screen each note talks about; you confirm it, and it shows up in that screen’s workspace.</p>
        </div>
      </div>

      <div className="g2">
        <section className="card">
          <div className="card-h"><h2>Add a note</h2></div>
          <div className="card-b stack" style={{ gap: 10 }}>
            <textarea aria-label="Note" placeholder="Paste a quote or a finding, e.g. “I couldn’t find the Pay button on my phone”" value={text} onChange={(e) => setText(e.target.value)} />
            <div className="row" style={{ gap: 8 }}>
              <select aria-label="Source type" value={source} onChange={(e) => setSource(e.target.value)}>{Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              <input aria-label="Source" placeholder="Source, e.g. Interview P4" value={label} onChange={(e) => setLabel(e.target.value)} className="grow" />
              <button className="btn pri" disabled={text.trim().length < 3} onClick={add}>Save note</button>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card-h"><h2>Import a CSV</h2><a className="btn s ghost" href={csvTemplate} download="smartdesign-research.csv"><Icon name="research" size={14} />CSV template</a></div>
          <div className="card-b stack" style={{ gap: 10 }}>
            <label
              className={`drop ${over ? 'over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) importCsv(f); }}
            >
              <Icon name="upload" size={22} />
              <span><b style={{ color: 'var(--brand)' }}>Choose a file</b> or drag it here</span>
              <span className="xs t3">Columns: text (required), source_type, source_label</span>
              <input ref={file} type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
            </label>
            {msg && <div className={msg.ok ? 'ok' : 'err'}>{msg.text}</div>}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-h" style={{ flexWrap: 'wrap' }}>
          <div className="seg" role="group" aria-label="Filter">
            {FILTERS.map(([f, l]) => (
              <button key={f} className={active === f ? 'on' : ''} onClick={() => setFilter(f)}>{l} <span className="c">{count(f)}</span></button>
            ))}
          </div>
          <input type="search" aria-label="Search notes" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 220 }} />
        </div>
        {!items ? <div className="card-b"><div className="skel" style={{ height: 120 }} /></div>
          : shown.length === 0 ? <div className="empty">{active === 'suggested' ? 'All caught up: nothing waiting for review.' : 'No notes here.'}</div> : (
          <div className="list">
            {shown.map((i) => (
              <div className="li" key={i.id}>
                <div>
                  <q>{i.text}</q>
                  <div className="meta">
                    <span className="src-ic"><Icon name={SOURCE_ICON[i.source_type] ?? 'quote'} size={13} />{SOURCE_LABELS[i.source_type] ?? i.source_type}{i.source_label ? ` · ${i.source_label}` : ''}</span>
                    <span className={`badge ${i.kind === 'market' ? 'brand' : 'outline'}`}>{i.kind === 'market' ? 'Market' : 'User'}</span>
                    <button className="btn ghost s danger" style={{ minHeight: 24, padding: '0 6px' }} onClick={() => remove(i)} aria-label="Delete note"><Icon name="trash" size={13} /></button>
                  </div>
                </div>
                <div className="link">
                  <select aria-label="Linked screen" value={i.screen_id ?? ''} onChange={(e) => relink(i, e.target.value)}>
                    <option value="">Not linked to a screen</option>{screens.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  {i.link_status === 'suggested' && (
                    <>
                      <span className="xs warn">Suggested: {fmtReason(i.link_reason)}</span>
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn s pri" onClick={() => confirm(i)}><Icon name="check" size={14} />Confirm</button>
                        <button className="btn s ghost" onClick={() => relink(i, '')}>Reject</button>
                      </div>
                    </>
                  )}
                  {i.link_status === 'confirmed' && i.screen_id && (
                    <Link className="xs row" style={{ gap: 4 }} to={`/screens/${i.screen_id}`}><Icon name="check" size={12} />Linked · open screen <Icon name="right" size={12} /></Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

const csvTemplate = 'data:text/csv;charset=utf-8,' + encodeURIComponent(
  'text,source_type,source_label\n"I could not find where to pay on my phone",usability_test,Session 3\n"Competitor X shows UPI first at checkout",competitor,Teardown\n',
);
