import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, setUnauthorizedHandler, type Me, type Notification, type Product } from './api';
import { LiveProvider, useLive, useLiveReload } from './live';
import { Login, Setup, Invite } from './pages/Auth';
import Flows from './pages/Flows';
import Flow from './pages/Flow';
import Step from './pages/Step';
import Research from './pages/Research';
import ActivityPage from './pages/Activity';
import Team from './pages/Team';
import Settings from './pages/Settings';
import { Avatar, Icon, Logo, SelectBox, Toaster, timeAgo } from './ui';

interface Session { me: Me; reloadMe: () => Promise<void> }
const SessionCtx = createContext<Session>(null as unknown as Session);
export const useSession = () => useContext(SessionCtx);

interface ProductCtxT { product: Product; days: number; setDays: (d: number) => void; to: (path: string) => string }
const ProductCtx = createContext<ProductCtxT>(null as unknown as ProductCtxT);
export const useProduct = () => useContext(ProductCtx);

export default function App() {
  const [boot, setBoot] = useState<{ needsSetup: boolean } | null>(null);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState('');

  const reloadMe = async () => {
    try { setMe(await api.get<Me>('/api/v2/me')); setError(''); }
    catch (e) { const st = (e as { status?: number }).status; if (st === 401) setMe(null); else setError((e as Error).message); }
  };
  useEffect(() => {
    setUnauthorizedHandler(() => setMe(null));
    api.get<{ needsSetup: boolean; user: unknown }>('/api/v2/bootstrap')
      .then((b) => { setBoot(b); if (b.user) reloadMe(); else setMe(null); })
      .catch((e) => setError(e.message));
  }, []);

  if (error && !me) return <div className="auth"><div className="card pad stack"><Logo /><b>Cannot load SmartDesign</b><p className="t2">{error}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div></div>;
  if (!boot || me === undefined) return <div className="auth"><div className="skel" style={{ width: 380, height: 320 }} /></div>;

  return (
    <>
      <Routes>
        <Route path="/invite/:token" element={<Invite onDone={reloadMe} />} />
        {boot.needsSetup && !me ? <Route path="*" element={<Setup onDone={async () => { setBoot({ needsSetup: false }); await reloadMe(); }} />} />
          : !me ? <Route path="*" element={<Login onDone={reloadMe} />} />
          : <Route path="*" element={<SessionCtx.Provider value={{ me, reloadMe }}><SignedIn /></SessionCtx.Provider>} />}
      </Routes>
      <Toaster />
    </>
  );
}

function SignedIn() {
  const { me } = useSession();
  const last = localStorage.getItem('sd_product');
  const first = me.products.find((p) => p.id === last) ?? me.products[0];
  return (
    <Routes>
      <Route path="/p/:pid/*" element={<ProductGate />} />
      <Route path="*" element={first ? <Navigate to={`/p/${first.id}`} replace /> : <NoProducts />} />
    </Routes>
  );
}

function NoProducts() {
  const { me } = useSession();
  return (
    <div className="auth"><div className="card pad stack" style={{ maxWidth: 420 }}>
      <Logo />
      <h1>No products yet</h1>
      <p className="t2">You are signed in as {me.user.email}, but nobody has given you access to a product. Ask an admin of {me.org?.name ?? 'your organization'} to add you.</p>
      <button className="btn" onClick={() => api.post('/api/v2/logout').then(() => location.assign('/'))}><Icon name="logout" />Log out</button>
    </div></div>
  );
}

function ProductGate() {
  const { pid } = useParams();
  const { me } = useSession();
  const product = me.products.find((p) => p.id === pid);
  const [days, setDaysState] = useState(() => Number(localStorage.getItem('sd_days')) || 30);
  useEffect(() => { if (product) localStorage.setItem('sd_product', product.id); }, [product?.id]);
  if (!product) return <main className="page narrow"><div className="card empty">You don’t have access to this product, or it no longer exists. <Link to="/">Go to your products</Link></div></main>;
  const setDays = (d: number) => { localStorage.setItem('sd_days', String(d)); setDaysState(d); };
  const to = (path: string) => `/p/${product.id}${path.startsWith('/') ? path : '/' + path}`;
  return (
    <ProductCtx.Provider value={{ product, days, setDays, to }}>
      <LiveProvider productId={product.id} meId={me.user.id} key={product.id}>
        <Shell />
      </LiveProvider>
    </ProductCtx.Provider>
  );
}

function Shell() {
  const { me } = useSession();
  const { product, to } = useProduct();
  const { presence, connected } = useLive();
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [toReview, setToReview] = useState(0);
  const loadCounts = () => api.get<{ status: string }[]>(`/api/v2/products/${product.id}/notes`).then((n) => setToReview(n.filter((x) => x.status === 'suggested').length)).catch(() => {});
  useEffect(() => { loadCounts(); }, [product.id]);
  useLiveReload(['notes'], loadCounts);
  const others = presence;

  return (
    <div className="shell">
      <aside className="side">
        <Link to={to('/')} className="logo"><Logo />SmartDesign</Link>
        <div className="proj">
          <span className="lbl">{me.org?.name ?? 'Product'}</span>
          <SelectBox label="Product" value={product.id} onChange={(id) => nav(`/p/${id}`)}>
            {me.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </SelectBox>
        </div>
        <nav className="nav" aria-label="Main">
          <NavLink to={to('/')} end className={({ isActive }) => (isActive || /\/(flows|steps)\//.test(pathname) ? 'active' : '')}><Icon name="flows" />Flows</NavLink>
          <NavLink to={to('/research')}><Icon name="research" />Research{toReview > 0 && <span className="count" title="Notes matched automatically, waiting for a person to confirm">{toReview}</span>}</NavLink>
          <NavLink to={to('/activity')}><Icon name="activity" />Activity</NavLink>
          <NavLink to={to('/team')}><Icon name="users" />Team</NavLink>
          {product.role === 'admin' && <NavLink to={to('/settings')}><Icon name="settings" />Settings</NavLink>}
        </nav>
        <div className="side-foot">
          <span className="row" style={{ gap: 8 }}><span className={`dot ${connected ? '' : 'off'}`} />{connected ? (others.length ? `${others.length} teammate${others.length > 1 ? 's' : ''} here now` : 'Live · only you here') : 'Reconnecting…'}</span>
          {others.length > 0 && <span className="row" style={{ gap: 4 }}>{others.slice(0, 6).map((p) => <Avatar key={p.id} id={p.id} name={p.name} size={22} ring />)}</span>}
        </div>
        <UserMenu />
      </aside>
      <div className="main">
        <Routes>
          <Route path="/" element={<Flows />} />
          <Route path="/flows/:fid" element={<Flow />} />
          <Route path="/steps/:sid" element={<Step />} />
          <Route path="/research" element={<Research />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/team" element={<Team />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<main className="page"><div className="card empty">Page not found. <Link to={to('/')}>Back to flows</Link></div></main>} />
        </Routes>
      </div>
    </div>
  );
}

function UserMenu() {
  const { me, reloadMe } = useSession();
  const { product, to } = useProduct();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useLiveReload(['notifications'], reloadMe);
  useEffect(() => {
    if (!open) return;
    api.get<Notification[]>('/api/v2/notifications').then(setItems).catch(() => {});
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const go = (n: Notification) => {
    setOpen(false);
    if (n.link) nav(n.product_id ? `/p/${n.product_id}${n.link}` : to(n.link));
  };
  const markRead = async () => { await api.post('/api/v2/notifications/read'); await reloadMe(); setItems((x) => x.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() }))); };
  return (
    <div className="me" ref={ref}>
      <button className="me-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Notifications and account${me.unread ? `, ${me.unread} unread` : ''}`}>
        <Avatar id={me.user.id} name={me.user.name} size={30} />
        <span className="grow" style={{ textAlign: 'left', overflow: 'hidden' }}><b className="sm" style={{ display: 'block' }}>{me.user.name}</b><span className="xs t3">{product.role}</span></span>
        <span className="bell"><Icon name="bell" />{me.unread > 0 && <i>{me.unread}</i>}</span>
      </button>
      {open && (
        <div className="pop card">
          <div className="row between" style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
            <b className="sm">Notifications</b>
            {me.unread > 0 && <button className="btn ghost s" onClick={markRead}>Mark all read</button>}
          </div>
          <div className="pop-list">
            {items.length === 0 && <p className="t3 sm" style={{ padding: 14 }}>Nothing yet. When someone mentions you or replies to you, it shows here.</p>}
            {items.map((n) => (
              <button key={n.id} className={`notif${n.read_at ? '' : ' unread'}`} onClick={() => go(n)}>
                <span>{n.text}</span><span className="xs t3">{timeAgo(n.created_at)}</span>
              </button>
            ))}
          </div>
          <div style={{ padding: 8, borderTop: '1px solid var(--border)' }}>
            <div className="xs t3" style={{ padding: '4px 6px 8px' }}>{me.user.email}</div>
            <button className="btn ghost s" style={{ width: '100%', justifyContent: 'flex-start' }} onClick={() => api.post('/api/v2/logout').then(() => location.assign('/'))}><Icon name="logout" />Log out</button>
          </div>
        </div>
      )}
    </div>
  );
}
