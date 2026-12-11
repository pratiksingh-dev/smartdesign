import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Platform } from '../api';
import { useProduct, useSession } from '../App';
import { useWhere } from '../live';
import { Icon, PLATFORM_LABEL, timeAgo, toast } from '../ui';

interface Conn { server_url: string; site: string; token_name: string; api_version: string; updated_at: string }

export default function Settings() {
  const { product } = useProduct();
  const { me, reloadMe } = useSession();
  const nav = useNavigate();
  useWhere('settings');
  const [name, setName] = useState(product.name);
  const [platforms, setPlatforms] = useState<Platform[]>(product.platforms);
  const [conn, setConn] = useState<Conn | null | undefined>(undefined);
  const [f, setF] = useState({ server_url: '', site: '', token_name: '', token_secret: '', api_version: '3.21' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [ok, setOk] = useState('');
  const [newProduct, setNewProduct] = useState('');

  useEffect(() => {
    setName(product.name); setPlatforms(product.platforms);
    api.get<Conn | null>(`/api/v2/products/${product.id}/tableau`).then((c) => { setConn(c); if (c) setF({ ...c, token_secret: '' }); });
  }, [product.id]);

  if (product.role !== 'admin') return <main className="page narrow"><div className="card empty">Only admins of {product.name} can change its settings.</div></main>;

  const saveProduct = async () => { try { await api.patch(`/api/v2/products/${product.id}`, { name, platforms }); await reloadMe(); toast('Saved'); } catch (e) { toast((e as Error).message); } };
  const saveTableau = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(''); setOk('');
    try {
      const r = await api.put<{ views: number }>(`/api/v2/products/${product.id}/tableau`, { ...f, token_secret: f.token_secret || undefined });
      setOk(`Connected. SmartDesign can see ${r.views} views.`); setConn(await api.get<Conn | null>(`/api/v2/products/${product.id}/tableau`)); setF({ ...f, token_secret: '' });
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  const disconnect = async () => { if (!confirm('Disconnect Tableau? Imported numbers stay.')) return; await api.del(`/api/v2/products/${product.id}/tableau`); setConn(null); setOk(''); };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  return (
    <main className="page narrow">
      <div className="ph"><div><div className="eyebrow">{product.name}</div><h1>Settings</h1></div></div>

      <section className="card">
        <div className="card-h"><h2>Product</h2></div>
        <div className="card-b stack">
          <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} /></label>
          <div className="field">Platforms
            <div className="chips">{(['android', 'ios', 'web'] as Platform[]).map((p) => (
              <label key={p} className={`chip${platforms.includes(p) ? ' on' : ''}`}><input type="checkbox" checked={platforms.includes(p)} onChange={(e) => setPlatforms(e.target.checked ? [...platforms, p] : platforms.filter((x) => x !== p))} />{PLATFORM_LABEL[p]}</label>
            ))}</div>
          </div>
          <div><button className="btn pri" onClick={saveProduct} disabled={!name.trim() || !platforms.length}>Save</button></div>
        </div>
      </section>

      <section className="card">
        <div className="card-h">
          <div><h2>Tableau</h2><div className="sub">Read-only access to views, so flows can sync their funnel numbers. Uses a personal access token.</div></div>
          {conn && <span className="badge good"><Icon name="check" size={12} />Connected</span>}
        </div>
        <form className="card-b stack" onSubmit={saveTableau}>
          <div className="map-grid">
            <label className="field">Server URL<input required type="url" placeholder="https://prod-apsoutheast-a.online.tableau.com" value={f.server_url} onChange={set('server_url')} /></label>
            <label className="field">Site<input placeholder="Site name in the URL after /site/; empty for Default" value={f.site} onChange={set('site')} /></label>
            <label className="field">Token name<input required value={f.token_name} onChange={set('token_name')} /></label>
            <label className="field">Token secret<input type="password" required={!conn} placeholder={conn ? 'Saved; type to replace' : ''} value={f.token_secret} onChange={set('token_secret')} autoComplete="off" /></label>
            <label className="field">REST API version<input value={f.api_version} onChange={set('api_version')} /></label>
          </div>
          <p className="xs t3">In Tableau: your avatar › My Account Settings › Personal Access Tokens › Create. The token acts as that user, so use an account that can see the funnel views. The secret is stored on this server and never sent back to the browser.</p>
          {err && <p className="err" role="alert">{err}</p>}{ok && <p className="ok">{ok}</p>}
          <div className="row">
            <button className="btn pri" disabled={busy}>{busy ? 'Checking…' : conn ? 'Test and update' : 'Test and connect'}</button>
            {conn && <button type="button" className="btn ghost danger" onClick={disconnect}>Disconnect</button>}
            {conn && <span className="xs t3">Last changed {timeAgo(conn.updated_at)}</span>}
          </div>
        </form>
      </section>

      {me.org && ['owner', 'admin'].includes(me.org.role) && (
        <section className="card">
          <div className="card-h"><div><h2>Add a product</h2><div className="sub">For another app or site of {me.org.name}, with its own flows and members.</div></div></div>
          <div className="card-b row" style={{ gap: 8 }}>
            <input className="grow" placeholder="Product name" value={newProduct} onChange={(e) => setNewProduct(e.target.value)} aria-label="Product name" />
            <button className="btn" disabled={!newProduct.trim()} onClick={async () => { const p = await api.post<{ id: string }>('/api/v2/products', { name: newProduct }); await reloadMe(); setNewProduct(''); nav(`/p/${p.id}`); }}><Icon name="plus" />Add product</button>
          </div>
        </section>
      )}
    </main>
  );
}
