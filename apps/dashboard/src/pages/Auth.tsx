import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Icon, Logo } from '../ui';

function AuthCard({ title, lede, children }: { title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card card">
        <div className="logo" style={{ padding: 0 }}><Logo />SmartDesign</div>
        <div><h1>{title}</h1>{lede && <p className="t2" style={{ marginTop: 6 }}>{lede}</p>}</div>
        {children}
      </div>
    </div>
  );
}

function useSubmit(fn: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await fn(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return { busy, err, submit };
}

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const { busy, err, submit } = useSubmit(async () => { await api.post('/api/v2/login', { email, password }); await onDone(); });
  return (
    <AuthCard title="Log in" lede="Funnels, screens and research for your team’s flows, in one place.">
      <form className="stack" onSubmit={submit}>
        <label className="field">Work email<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field">Password<input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="xs t3">No account? Ask a teammate who uses SmartDesign to invite you.</p>
      </form>
    </AuthCard>
  );
}

export function Setup({ onDone }: { onDone: () => Promise<void> }) {
  const [f, setF] = useState({ org_name: '', product_name: '', name: '', email: '', password: '', demo: true });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'demo' ? e.target.checked : e.target.value });
  const { busy, err, submit } = useSubmit(async () => { await api.post('/api/v2/setup', f); await onDone(); });
  return (
    <AuthCard title="Set up SmartDesign" lede="You become the owner. You can invite designers and PMs once you are in.">
      <form className="stack" onSubmit={submit}>
        <div className="g2" style={{ gap: 12, gridTemplateColumns: '1fr 1fr' }}>
          <label className="field">Company<input required placeholder="e.g. Acme" value={f.org_name} onChange={set('org_name')} /></label>
          <label className="field">First product<input required placeholder="e.g. Acme app" value={f.product_name} onChange={set('product_name')} /></label>
        </div>
        <label className="field">Your name<input required autoComplete="name" value={f.name} onChange={set('name')} /></label>
        <label className="field">Work email<input type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></label>
        <label className="field">Password<input type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" value={f.password} onChange={set('password')} /></label>
        <label className="check"><input type="checkbox" checked={f.demo} onChange={set('demo')} /><span>Also add a demo product with sample data, to look around first</span></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Setting up…' : 'Create workspace'}</button>
      </form>
    </AuthCard>
  );
}

export function Invite({ onDone }: { onDone: () => Promise<void> }) {
  const { token } = useParams();
  const nav = useNavigate();
  const [inv, setInv] = useState<{ email: string; org: string; product: string | null; has_account: boolean } | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [name, setName] = useState(''); const [password, setPassword] = useState('');
  useEffect(() => { api.get<typeof inv>(`/api/v2/invites/${token}`).then(setInv).catch((e) => setLoadErr(e.message)); }, [token]);
  const { busy, err, submit } = useSubmit(async () => {
    await api.post(`/api/v2/invites/${token}/accept`, { name: name || undefined, password });
    await onDone(); nav('/');
  });
  if (loadErr) return <AuthCard title="Invite not valid" lede={loadErr}><a className="btn" href="/"><Icon name="back" />Go to log in</a></AuthCard>;
  if (!inv) return <div className="auth"><div className="skel" style={{ width: 380, height: 300 }} /></div>;
  return (
    <AuthCard title={`Join ${inv.product ?? inv.org}`} lede={<>You were invited to {inv.org}{inv.product ? <> · <b>{inv.product}</b></> : null} as <b>{inv.email}</b>.</>}>
      <form className="stack" onSubmit={submit}>
        {!inv.has_account && <label className="field">Your name<input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>}
        <label className="field">{inv.has_account ? 'Your password' : 'Choose a password'}
          <input type="password" required minLength={8} autoComplete={inv.has_account ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="btn pri" disabled={busy}>{busy ? 'Joining…' : 'Join'}</button>
      </form>
    </AuthCard>
  );
}
