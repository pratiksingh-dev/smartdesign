import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type CsvPreview, type ImportResult, type Mapping } from '../api';
import { useProduct } from '../App';
import { Icon, Modal, fmtDay, readFile, toast } from '../ui';

interface View { id: string; name: string; workbook: string | null }

/** Bring funnel numbers into a flow: from a Tableau view (live) or from a CSV exported from anywhere. */
export default function ImportDialog({ flowId, hasSteps, savedView, onClose, onDone }: {
  flowId: string; hasSteps: boolean; savedView: string | null; onClose: () => void; onDone: () => void;
}) {
  const { product, to } = useProduct();
  const [tab, setTab] = useState<'tableau' | 'csv'>('tableau');
  const [connected, setConnected] = useState<boolean | null>(null);
  const [views, setViews] = useState<View[] | null>(null);
  const [viewId, setViewId] = useState(savedView ?? '');
  const [search, setSearch] = useState('');
  const [csv, setCsv] = useState<{ text: string; name: string } | null>(null);
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [dateFormat, setDateFormat] = useState<'auto' | 'dmy' | 'mdy'>('auto');
  const [createSteps, setCreateSteps] = useState(!hasSteps);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    api.get<unknown>(`/api/v2/products/${product.id}/tableau`).then((c) => {
      setConnected(!!c);
      if (!c) { setTab('csv'); return; }
      api.get<View[]>(`/api/v2/products/${product.id}/tableau/views`).then(setViews).catch((e) => setErr(e.message));
    }).catch(() => { setConnected(false); setTab('csv'); });
  }, [product.id]);

  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(''); } };
  const usePreview = (p: CsvPreview) => { setPreview(p); setMapping(p.guess); setResult(null); };

  const pickView = (id: string) => { setViewId(id); setPreview(null); if (id) run('Reading the view from Tableau…', async () => usePreview(await api.post<CsvPreview>(`/api/v2/flows/${flowId}/tableau/preview`, { view_id: id }))); };
  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    const text = await readFile(f, 'text'); setCsv({ text, name: f.name }); setPreview(null);
    run('Reading the file…', async () => usePreview(await api.post<CsvPreview>(`/api/v2/flows/${flowId}/import/preview`, { csv: text })));
  };
  const doImport = () => run('Importing…', async () => {
    const opts = { mapping, date_format: dateFormat, create_steps: createSteps };
    const r = tab === 'tableau'
      ? await api.post<ImportResult>(`/api/v2/flows/${flowId}/tableau/sync`, { view_id: viewId, view_name: views?.find((v) => v.id === viewId)?.name, ...opts })
      : await api.post<ImportResult>(`/api/v2/flows/${flowId}/import`, { csv: csv!.text, filename: csv!.name, ...opts });
    setResult(r); onDone(); toast(`Imported ${r.days} days of numbers`);
  });

  const shown = useMemo(() => (views ?? []).filter((v) => `${v.workbook ?? ''} ${v.name}`.toLowerCase().includes(search.toLowerCase())).slice(0, 200), [views, search]);

  return (
    <Modal title="Add funnel numbers" onClose={onClose} wide>
      <div className="stack">
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === 'tableau'} className={tab === 'tableau' ? 'on' : ''} onClick={() => { setTab('tableau'); setPreview(null); setResult(null); }}>Tableau view</button>
          <button role="tab" aria-selected={tab === 'csv'} className={tab === 'csv' ? 'on' : ''} onClick={() => { setTab('csv'); setPreview(null); setResult(null); }}>CSV file</button>
        </div>

        {tab === 'tableau' && connected === false && (
          <div className="callout">
            <Icon name="link" />
            <div>Tableau is not connected for {product.name} yet. {product.role === 'admin'
              ? <>Connect it in <Link to={to('/settings')} onClick={onClose}>Settings</Link> with a personal access token.</>
              : 'Ask an admin to connect it in Settings.'} Meanwhile, download the view’s data from Tableau as CSV and use the CSV tab.</div>
          </div>
        )}
        {tab === 'tableau' && connected && (
          <div className="stack" style={{ gap: 8 }}>
            <label className="field">Find the view that holds this funnel
              <input placeholder="Search workbooks and views" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            {!views && !err && <div className="skel" style={{ height: 120 }} />}
            {views && (
              <div className="viewlist" role="listbox" aria-label="Tableau views">
                {shown.map((v) => (
                  <button key={v.id} role="option" aria-selected={v.id === viewId} className={v.id === viewId ? 'on' : ''} onClick={() => pickView(v.id)}>
                    <Icon name="table" size={14} /><span className="grow">{v.name}</span><span className="xs t3">{v.workbook}</span>
                  </button>
                ))}
                {shown.length === 0 && <p className="t3 sm" style={{ padding: 10 }}>No views match.</p>}
              </div>
            )}
          </div>
        )}

        {tab === 'csv' && (
          <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]); }}>
            <input type="file" accept=".csv,.tsv,.txt,text/csv" onChange={(e) => pickFile(e.target.files?.[0])} />
            <Icon name="upload" size={22} />
            <b>{csv ? csv.name : 'Drop a CSV here, or click to choose'}</b>
            <span className="xs">From Tableau: open the view, then Download › Data (or Crosstab) › CSV. One row per step and day works best: date, platform, step, users.</span>
          </label>
        )}

        {busy && <p className="t2 sm row" style={{ gap: 8 }}><span className="spin" />{busy}</p>}
        {err && <p className="err" role="alert">{err}</p>}

        {preview && mapping && !result && (
          <MappingEditor preview={preview} mapping={mapping} setMapping={setMapping} dateFormat={dateFormat} setDateFormat={setDateFormat} createSteps={createSteps} setCreateSteps={setCreateSteps} hasSteps={hasSteps} />
        )}

        {result && (
          <div className="callout good">
            <Icon name="check" />
            <div>
              Saved <b>{result.saved.toLocaleString()}</b> numbers: {result.days} days from {fmtDay(result.from)} to {fmtDay(result.to)}, platforms: {result.platforms.join(', ')}.
              {result.unmatched.length > 0 && <div className="warn" style={{ marginTop: 6 }}>Not imported, because no step has this name: {result.unmatched.slice(0, 8).map((u) => `“${u}”`).join(', ')}. Tick “Add missing steps”, or rename a step to match.</div>}
              {result.skipped_dates > 0 && <div className="warn" style={{ marginTop: 6 }}>{result.skipped_dates} rows had a date that could not be read.</div>}
              {!!result.segments?.length && <div className="t2" style={{ marginTop: 6 }}>Segments found: {result.segments.join(', ')}. To see one of them on its own, add a path in “Add paths” and pick the segment.</div>}
              {tab === 'tableau' && <div className="t2" style={{ marginTop: 6 }}>Next time, “Sync from Tableau” on the flow fetches this view again with the same columns.</div>}
            </div>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button className="btn" onClick={onClose}>{result ? 'Done' : 'Cancel'}</button>
          {!result && <button className="btn pri" disabled={!preview || !mapping || !!busy} onClick={doImport}>Import numbers</button>}
        </div>
      </div>
    </Modal>
  );
}

function MappingEditor({ preview, mapping, setMapping, dateFormat, setDateFormat, createSteps, setCreateSteps, hasSteps }: {
  preview: CsvPreview; mapping: Mapping; setMapping: (m: Mapping) => void; dateFormat: string; setDateFormat: (d: 'auto' | 'dmy' | 'mdy') => void;
  createSteps: boolean; setCreateSteps: (b: boolean) => void; hasSteps: boolean;
}) {
  const h = preview.headers;
  const Col = ({ label, value, onChange, optional }: { label: string; value: string | null | undefined; onChange: (v: string | null) => void; optional?: string }) => (
    <label className="field">{label}
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        {optional && <option value="">{optional}</option>}
        {h.map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>
  );
  const shownCols = mapping.format === 'long' ? [mapping.date, mapping.platform, mapping.step, mapping.value].filter(Boolean) as string[] : [mapping.date, mapping.platform, ...mapping.steps].filter(Boolean) as string[];
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between">
        <b className="sm">{preview.total.toLocaleString()} rows found. Which column is which?</b>
        <div className="seg">
          <button className={mapping.format === 'long' ? 'on' : ''} onClick={() => setMapping({ format: 'long', step: h[0], value: h[h.length - 1], date: mapping.date, platform: mapping.platform })}>One row per step</button>
          <button className={mapping.format === 'wide' ? 'on' : ''} onClick={() => setMapping({ format: 'wide', steps: [], date: mapping.date, platform: mapping.platform })}>One column per step</button>
        </div>
      </div>
      <div className="map-grid">
        {mapping.format === 'long' ? <>
          <Col label="Step name" value={mapping.step} onChange={(v) => setMapping({ ...mapping, step: v ?? h[0] })} />
          <Col label="Users (number)" value={mapping.value} onChange={(v) => setMapping({ ...mapping, value: v ?? h[0] })} />
        </> : (
          <div className="field" style={{ gridColumn: 'span 2' }}>Step columns, in funnel order
            <div className="chips">{h.filter((c) => c !== mapping.date && c !== mapping.platform && c !== mapping.segment).map((c) => (
              <label key={c} className={`chip${mapping.steps.includes(c) ? ' on' : ''}`}><input type="checkbox" checked={mapping.steps.includes(c)} onChange={(e) => setMapping({ ...mapping, steps: e.target.checked ? [...mapping.steps, c] : mapping.steps.filter((x) => x !== c) })} />{c}</label>
            ))}</div>
          </div>
        )}
        <Col label="Date" value={mapping.date} optional="No date column (use today)" onChange={(v) => setMapping({ ...mapping, date: v })} />
        <Col label="Platform" value={mapping.platform} optional="No platform column (all platforms)" onChange={(v) => setMapping({ ...mapping, platform: v })} />
        <Col label="Segment (optional)" value={mapping.segment ?? null} optional="No segment column (everyone)" onChange={(v) => setMapping({ ...mapping, segment: v })} />
        <label className="field">Dates look like
          <select value={dateFormat} onChange={(e) => setDateFormat(e.target.value as 'auto')}>
            <option value="auto">Detect (2026-03-31, 31 Mar 2026…)</option><option value="dmy">31/03/2026 (day first)</option><option value="mdy">03/31/2026 (month first)</option>
          </select>
        </label>
      </div>
      <label className="check"><input type="checkbox" checked={createSteps} onChange={(e) => setCreateSteps(e.target.checked)} />
        <span>{hasSteps ? 'Add steps that are not in this flow yet' : 'Create this flow’s steps from the file'} <span className="t3">(otherwise rows are matched to existing steps by name)</span></span>
      </label>
      <div className="table-wrap">
        <table className="els sample">
          <thead><tr>{shownCols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{preview.sample.slice(0, 5).map((r, i) => <tr key={i}>{shownCols.map((c) => <td key={c}>{r[c]}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </div>
  );
}
