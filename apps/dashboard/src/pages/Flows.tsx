import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, can, type FlowSummary } from '../api';
import { useProduct } from '../App';
import { useLive, useLiveReload, useWhere } from '../live';
import { Avatars, Empty, Icon, Modal, PLATFORM_LABEL, RangePicker, SelectBox, fmtDay, fmtNum, sevOf, toast } from '../ui';

export default function Flows() {
  const { product, days, setDays, to } = useProduct();
  const { presence } = useLive();
  const [platform, setPlatform] = useState('all');
  const [flows, setFlows] = useState<FlowSummary[] | null>(null);
  const [err, setErr] = useState('');
  const [adding, setAdding] = useState(false);
  useWhere('flows');

  const load = () => api.get<FlowSummary[]>(`/api/v2/products/${product.id}/flows?days=${days}&platform=${platform}`).then((f) => { setFlows(f); setErr(''); }).catch((e) => setErr(e.message));
  useEffect(() => { setFlows(null); load(); }, [product.id, days, platform]);
  useLiveReload(['flows', 'flow:*'], load);

  const viewers = (fid: string) => presence.filter((p) => p.where.includes(`flow:${fid}`) || p.where.some((w) => w.startsWith(`step:`) && w.endsWith(`@${fid}`)));
  const withData = flows?.filter((f) => f.worst && f.started) ?? [];
  const focus = withData.slice().sort((a, b) => lost(b) - lost(a))[0];
  const areas = [...new Set(flows?.map((f) => f.area) ?? [])];

  return (
    <main className="page">
      <div className="ph">
        <div>
          <div className="eyebrow">{product.name}</div>
          <h1>Flows</h1>
          <p className="lede">Every flow is a funnel. Open one to see each step’s screen, how many people reach it, and what research says about it.</p>
        </div>
        <div className="row">
          {product.platforms.length > 1 && (
            <SelectBox label="Platform" value={platform} onChange={setPlatform}>
              <option value="all">All platforms</option>
              {product.platforms.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}
            </SelectBox>
          )}
          <RangePicker days={days} setDays={setDays} />
          {can(product.role, 'editor') && <button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" />New flow</button>}
        </div>
      </div>

      {err && <div className="card pad err">{err}</div>}
      {!flows && !err && <div className="flow-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 250 }} />)}</div>}

      {flows && flows.length === 0 && (
        <div className="card">
          <Empty icon="flows" title="No flows yet">
            A flow is a journey you already track as a funnel, such as sign up or checkout. Add one, then bring in its numbers from Tableau or a CSV.
            {can(product.role, 'editor') && <div style={{ marginTop: 14 }}><button className="btn pri" onClick={() => setAdding(true)}><Icon name="plus" />New flow</button></div>}
          </Empty>
        </div>
      )}

      {focus && focus.worst && (
        <Link to={to(`/steps/${focus.worst.step_id}`)} className="card focus-card">
          <div className="focus-shot">{focus.steps.find((s) => s.id === focus.worst!.step_id)?.image ? <img src={`/uploads/${focus.steps.find((s) => s.id === focus.worst!.step_id)!.image}`} alt="" /> : <Icon name="image" size={28} />}</div>
          <div className="stack" style={{ gap: 8 }}>
            <span className="badge crit"><Icon name="flag" size={13} />Biggest leak this period</span>
            <h2 className="focus-title">{focus.name} › {focus.worst.name}</h2>
            <p className="t2">
              <b className="crit">{focus.worst.drop}%</b> of people on <b>{focus.worst.name}</b> never reach <b>{focus.worst.next}</b>
              {focus.worst.platform && <> · worst on <b>{PLATFORM_LABEL[focus.worst.platform]}</b></>}. That is about <b>{fmtNum(Math.round(lost(focus)))}</b> people in the last {days} days.
            </p>
            <span className="row sm" style={{ gap: 6, color: 'var(--brand)' }}>Open the step<Icon name="arrow" size={14} /></span>
          </div>
        </Link>
      )}

      {flows && flows.length > 0 && (
        <div className="flow-grid">
          {areas.flatMap((area) => flows.filter((f) => f.area === area)).map((f) => <FlowCard key={f.id} f={f} viewers={viewers(f.id)} showArea={areas.length > 1} />)}
        </div>
      )}

      {adding && <NewFlow onClose={() => setAdding(false)} />}
    </main>
  );
}

// people lost at the worst step over the period: users who reached it × share who left
const lost = (f: FlowSummary) => (f.worst ? f.worst.users * (f.worst.drop / 100) : 0);

function FlowCard({ f, viewers, showArea }: { f: FlowSummary; viewers: { id: string; name: string }[]; showArea: boolean }) {
  const { to } = useProduct();
  const delta = f.conversion !== null && f.previous !== null ? Math.round((f.conversion - f.previous) * 10) / 10 : null;
  return (
    <Link to={to(`/flows/${f.id}`)} className="card fc">
      <div className="fc-strip">
        {f.steps.slice(0, 6).map((s) => (
          <div key={s.id} className={`fc-shot${f.worst?.step_id === s.id ? ' leak' : ''}`} title={s.name}>
            {s.image ? <img src={`/uploads/${s.image}`} alt="" loading="lazy" /> : <span>{s.name}</span>}
          </div>
        ))}
        {f.steps.length === 0 && <span className="t3 sm" style={{ margin: 'auto' }}>No steps yet</span>}
        {f.steps.length > 6 && <div className="fc-more">+{f.steps.length - 6}</div>}
        {viewers.length > 0 && <span className="fc-here"><Avatars people={viewers} size={24} /></span>}
      </div>
      <div className="fc-body">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            {showArea && <div className="area" style={{ fontSize: 11 }}>{f.area}</div>}
            <div className="fc-name">{f.name}</div>
            <div className="xs t3">{f.steps.length} steps{f.paths > 1 ? ` · ${f.paths} paths` : ""}{f.owner_name ? ` · ${f.owner_name}` : ''}</div>
          </div>
          {f.conversion !== null ? (
            <div style={{ textAlign: 'right' }}>
              <div className="fc-conv num">{f.conversion}%</div>
              <div className="xs t3">{delta === null ? 'convert' : <span className={delta >= 0 ? 'good' : 'crit'}>{delta >= 0 ? '▲' : '▼'} {Math.abs(delta)} pts</span>}</div>
            </div>
          ) : <span className="badge outline">No numbers yet</span>}
        </div>
        {f.worst ? (
          <div className={`fc-leak ${sevOf(f.worst.drop)}`}>
            <Icon name="exit" size={14} />
            <span><b>{f.worst.drop}%</b> leave at {f.worst.name}{f.worst.platform ? ` · worst on ${PLATFORM_LABEL[f.worst.platform]}` : ''}</span>
          </div>
        ) : <div className="fc-leak none"><Icon name="table" size={14} /><span>{f.has_data ? 'No drop found' : 'Add numbers from Tableau or a CSV'}</span></div>}
        <div className="fc-meta">
          <span title="Confirmed research notes"><Icon name="quote" size={13} />{f.notes}</span>
          <span title="Open ideas"><Icon name="bulb" size={13} />{f.ideas}</span>
          <span title="Open comment threads"><Icon name="chat" size={13} />{f.comments}</span>
          {f.to && <span className="grow" style={{ textAlign: 'right' }}>data to {fmtDay(f.to)}</span>}
        </div>
      </div>
    </Link>
  );
}

function NewFlow({ onClose }: { onClose: () => void }) {
  const { product, to } = useProduct();
  const nav = useNavigate();
  const [name, setName] = useState(''); const [area, setArea] = useState(''); const [steps, setSteps] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const f = await api.post<{ id: string }>(`/api/v2/products/${product.id}/flows`, { name, area: area || 'General', steps: steps.split('\n').map((s) => s.trim()).filter(Boolean) });
      toast('Flow created'); nav(to(`/flows/${f.id}`));
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  };
  return (
    <Modal title="New flow" onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <label className="field">Name<input required placeholder="e.g. KYC" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Area <span className="t3" style={{ fontWeight: 400 }}>groups flows on the home page</span><input placeholder="e.g. Onboarding" value={area} onChange={(e) => setArea(e.target.value)} /></label>
        <label className="field">Steps, one per line, in funnel order
          <textarea rows={6} placeholder={'KYC intro\nPAN details\nAadhaar OTP\nSelfie\nKYC approved'} value={steps} onChange={(e) => setSteps(e.target.value)} />
          <span className="xs t3" style={{ fontWeight: 400 }}>You can leave this empty: importing a Tableau view or CSV can create the steps for you.</span>
        </label>
        {err && <p className="err">{err}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={busy}>Create flow</button></div>
      </form>
    </Modal>
  );
}
