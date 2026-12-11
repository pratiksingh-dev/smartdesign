import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, can, type FlowSummary, type Note } from '../api';
import { useProduct } from '../App';
import { useLiveReload, useWhere } from '../live';
import { Empty, Icon, Modal, SOURCE_ICON, fmtReason, readFile, timeAgo, toast } from '../ui';

const SOURCES: [string, string][] = [['interview', 'Interview'], ['usability_test', 'Usability test'], ['survey', 'Survey'], ['review', 'App review'], ['support_ticket', 'Support ticket'], ['competitor', 'Competitor'], ['report', 'Report'], ['other', 'Other']];
type Tab = 'review' | 'unlinked' | 'linked' | 'all';

export default function Research() {
  const { product, to } = useProduct();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [tab, setTab] = useState<Tab | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const editor = can(product.role, 'editor');
  useWhere('research');

  const load = () => api.get<Note[]>(`/api/v2/products/${product.id}/notes`).then(setNotes).catch(() => setNotes([]));
  useEffect(() => { load(); api.get<FlowSummary[]>(`/api/v2/products/${product.id}/flows`).then(setFlows).catch(() => {}); }, [product.id]);
  useLiveReload(['notes'], load);

  const counts = { review: 0, unlinked: 0, linked: 0, all: notes?.length ?? 0 };
  for (const n of notes ?? []) counts[n.status === 'suggested' ? 'review' : n.status === 'unlinked' ? 'unlinked' : 'linked']++;
  const active: Tab = tab ?? (counts.review ? 'review' : 'all');
  const shown = (notes ?? []).filter((n) => (active === 'all' || (active === 'review' ? n.status === 'suggested' : active === 'unlinked' ? n.status === 'unlinked' : n.status === 'confirmed'))
    && (!q || `${n.text} ${n.source_label ?? ''} ${n.step_name ?? ''}`.toLowerCase().includes(q.toLowerCase())));

  const link = async (n: Note, stepId: string) => { await api.patch(`/api/v2/notes/${n.id}`, { step_id: stepId || null }); load(); toast(stepId ? 'Linked' : 'Unlinked'); };
  const confirmNote = async (n: Note) => { await api.patch(`/api/v2/notes/${n.id}`, { status: 'confirmed' }); load(); };
  const remove = async (n: Note) => { if (!confirm('Delete this note?')) return; await api.del(`/api/v2/notes/${n.id}`); load(); };

  return (
    <main className="page">
      <div className="ph">
        <div>
          <div className="eyebrow">{product.name}</div>
          <h1>Research</h1>
          <p className="lede">Quotes and findings from interviews, tests, reviews and tickets, each linked to the step it is about. SmartDesign suggests a step from the words in the note; a person confirms it.</p>
        </div>
        {editor && <div className="row"><button className="btn" onClick={() => setImporting(true)}><Icon name="upload" />Import CSV</button><button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" />Add note</button></div>}
      </div>

      <div className="row between">
        <div className="seg" role="tablist">
          {([['review', 'To review'], ['unlinked', 'Not linked'], ['linked', 'Linked'], ['all', 'All']] as [Tab, string][]).map(([k, v]) => (
            <button key={k} role="tab" aria-selected={active === k} className={active === k ? 'on' : ''} onClick={() => setTab(k)}>{v} <span className="c">{counts[k]}</span></button>
          ))}
        </div>
        <input placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} aria-label="Search notes" />
      </div>

      <section className="card">
        {!notes && <div className="card-b"><div className="skel" style={{ height: 160 }} /></div>}
        {notes && shown.length === 0 && <Empty icon="research" title={active === 'review' ? 'Nothing to review' : 'No notes here'}>{notes.length === 0 ? 'Add notes one by one or import a CSV with a “text” column (optional: source_type, source_label).' : 'Try another tab or search.'}</Empty>}
        <div className="list">
          {shown.map((n) => (
            <div key={n.id} className="li">
              <div>
                <q>{n.text}</q>
                <div className="meta">
                  <span className="src-ic"><Icon name={SOURCE_ICON[n.source_type] ?? 'quote'} size={13} />{n.source_label ?? n.source_type}</span>
                  {n.kind === 'market' && <span className="badge outline">Market</span>}
                  <span className="t3">{n.author ? `${n.author} · ` : ''}{timeAgo(n.created_at)}</span>
                  {editor && <button className="btn ghost s icon-only" onClick={() => remove(n)} aria-label="Delete note"><Icon name="trash" size={13} /></button>}
                </div>
              </div>
              <div className="link">
                {n.status === 'suggested' && <span className="xs warn"><Icon name="sparkle" size={12} /> Suggested, {fmtReason(n.reason)}</span>}
                {n.step_id && n.flow_id && <Link className="sm" to={to(`/steps/${n.step_id}`)}>{n.flow_name} › {n.step_name}</Link>}
                {editor && (
                  <select value={n.step_id ?? ''} onChange={(e) => link(n, e.target.value)} aria-label="Linked step">
                    <option value="">Not linked</option>
                    {flows.map((f) => <optgroup key={f.id} label={f.name}>{f.steps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
                  </select>
                )}
                {editor && n.status === 'suggested' && <button className="btn s" onClick={() => confirmNote(n)}><Icon name="check" size={13} />Confirm</button>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {adding && <AddNote flows={flows} onClose={() => setAdding(false)} onDone={load} />}
      {importing && <ImportNotes onClose={() => setImporting(false)} onDone={load} />}
    </main>
  );
}

function AddNote({ flows, onClose, onDone }: { flows: FlowSummary[]; onClose: () => void; onDone: () => void }) {
  const { product } = useProduct();
  const [text, setText] = useState(''); const [src, setSrc] = useState('interview'); const [label, setLabel] = useState(''); const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const n = await api.post<Note>(`/api/v2/products/${product.id}/notes`, { text, source_type: src, source_label: label || undefined, kind: ['competitor', 'report'].includes(src) ? 'market' : 'user', step_id: step || null });
      toast(n.status === 'suggested' ? 'Saved, with a suggested step to review' : 'Note saved'); onDone(); onClose();
    } catch (x) { setErr((x as Error).message); }
  };
  return (
    <Modal title="Add research note" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field">Quote or finding<textarea required rows={4} value={text} onChange={(e) => setText(e.target.value)} /></label>
        <div className="map-grid">
          <label className="field">Source<select value={src} onChange={(e) => setSrc(e.target.value)}>{SOURCES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="field">Label<input placeholder="e.g. Interview P3" value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        </div>
        <label className="field">Step
          <select value={step} onChange={(e) => setStep(e.target.value)}>
            <option value="">Let SmartDesign suggest one</option>
            {flows.map((f) => <optgroup key={f.id} label={f.name}>{f.steps.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
          </select>
        </label>
        {err && <p className="err">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn pri">Save note</button></div>
      </form>
    </Modal>
  );
}

function ImportNotes({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { product } = useProduct();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const pick = async (f: File | undefined) => {
    if (!f) return; setBusy(true); setErr('');
    try {
      const r = await api.post<{ imported: number; suggested: number; skipped_lines: number[] }>(`/api/v2/products/${product.id}/notes/import`, { csv: await readFile(f, 'text') });
      setMsg(`Imported ${r.imported} notes. ${r.suggested} got a suggested step to review.${r.skipped_lines.length ? ` Skipped lines without text: ${r.skipped_lines.slice(0, 10).join(', ')}.` : ''}`); onDone();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Import research notes" onClose={onClose}>
      <div className="stack">
        <label className="drop"><input type="file" accept=".csv,text/csv" onChange={(e) => pick(e.target.files?.[0])} /><Icon name="upload" size={22} /><b>{busy ? 'Importing…' : 'Choose a CSV'}</b>
          <span className="xs">Columns: <code>text</code> (required), <code>source_type</code> (interview, usability_test, survey, review, support_ticket, competitor, report), <code>source_label</code></span></label>
        {msg && <p className="ok">{msg}</p>}{err && <p className="err">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn" onClick={onClose}>Done</button></div>
      </div>
    </Modal>
  );
}
