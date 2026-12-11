import { useEffect, useState } from 'react';
import { api, type Member, type Role } from '../api';
import { useProduct, useSession } from '../App';
import { useLive, useLiveReload, useWhere } from '../live';
import { Avatar, Icon, timeAgo, toast } from '../ui';

const ROLE_HELP: Record<Role, string> = {
  viewer: 'Sees everything, can comment',
  editor: 'Also edits flows, screens, numbers, research and ideas',
  admin: 'Also manages people, Tableau and settings',
};

export default function Team() {
  const { product } = useProduct();
  const { me } = useSession();
  const { presence } = useLive();
  const [data, setData] = useState<{ members: Member[]; invites: { token: string; email: string; role: Role; created_at: string }[] } | null>(null);
  const [email, setEmail] = useState(''); const [role, setRole] = useState<Role>('editor');
  const [link, setLink] = useState(''); const [err, setErr] = useState('');
  const admin = product.role === 'admin';
  useWhere('team');
  const load = () => api.get<NonNullable<typeof data>>(`/api/v2/products/${product.id}/members`).then(setData).catch(() => {});
  useEffect(() => { load(); }, [product.id]);
  useLiveReload(['members'], load);

  const inviteUrl = (t: string) => `${location.origin}/invite/${t}`;
  const copy = (t: string) => navigator.clipboard?.writeText(inviteUrl(t)).then(() => toast('Invite link copied'), () => {});
  const invite = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setLink('');
    try {
      const r = await api.post<{ token?: string; added?: boolean }>(`/api/v2/products/${product.id}/invites`, { email, role });
      if (r.added) toast(`${email} already had an account and now has access`);
      if (r.token) { setLink(inviteUrl(r.token)); copy(r.token); }
      setEmail(''); load();
    } catch (x) { setErr((x as Error).message); }
  };
  const setMemberRole = async (m: Member, r: Role) => { try { await api.patch(`/api/v2/products/${product.id}/members/${m.id}`, { role: r }); toast('Role changed'); load(); } catch (x) { toast((x as Error).message); } };
  const remove = async (m: Member) => { if (!confirm(`Remove ${m.name} from ${product.name}?`)) return; try { await api.del(`/api/v2/products/${product.id}/members/${m.id}`); load(); } catch (x) { toast((x as Error).message); } };
  const online = new Set(presence.map((p) => p.id));

  return (
    <main className="page narrow">
      <div className="ph"><div><div className="eyebrow">{product.name}</div><h1>Team</h1><p className="lede">People with access to {product.name}. Each product has its own members, so a teammate only sees the products they were added to.</p></div></div>

      {admin && (
        <section className="card">
          <div className="card-h"><div><h2>Invite someone</h2><div className="sub">SmartDesign makes a link for you to send them on Slack or email. It does not send email itself yet.</div></div></div>
          <form className="card-b stack" onSubmit={invite}>
            <div className="row" style={{ gap: 8 }}>
              <input className="grow" type="email" required placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
              <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role">
                <option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option>
              </select>
              <button className="btn pri">Create invite</button>
            </div>
            <span className="xs t3">{ROLE_HELP[role]}</span>
            {err && <p className="err">{err}</p>}
            {link && <div className="callout good"><Icon name="link" /><div className="grow">Invite link (copied): <code className="mono" style={{ wordBreak: 'break-all' }}>{link}</code></div></div>}
          </form>
        </section>
      )}

      <section className="card">
        <div className="card-h"><h2>Members</h2></div>
        {!data && <div className="card-b"><div className="skel" style={{ height: 120 }} /></div>}
        {data?.members.map((m) => (
          <div key={m.id} className="act">
            <span style={{ position: 'relative' }}><Avatar id={m.id} name={m.name} size={32} />{online.has(m.id) && <span className="dot online" title="Here now" />}</span>
            <div className="grow"><b className="sm">{m.name}{m.id === me.user.id && <span className="t3"> (you)</span>}</b><div className="xs t3">{m.email}{m.org_role !== 'member' && ` · organization ${m.org_role}`}</div></div>
            {admin && m.org_role === 'member' && m.id !== me.user.id ? (
              <>
                <select value={m.role} onChange={(e) => setMemberRole(m, e.target.value as Role)} aria-label={`Role of ${m.name}`}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="admin">Admin</option></select>
                <button className="btn ghost s icon-only danger" onClick={() => remove(m)} aria-label={`Remove ${m.name}`}><Icon name="x" size={14} /></button>
              </>
            ) : <span className="badge">{m.role}</span>}
          </div>
        ))}
      </section>

      {admin && data && data.invites.length > 0 && (
        <section className="card">
          <div className="card-h"><h2>Waiting to join</h2></div>
          {data.invites.map((i) => (
            <div key={i.token} className="act">
              <span className="av" style={{ width: 32, height: 32 }}><Icon name="users" size={14} /></span>
              <div className="grow"><b className="sm">{i.email}</b><div className="xs t3">{i.role} · invited {timeAgo(i.created_at)}</div></div>
              <button className="btn s" onClick={() => copy(i.token)}><Icon name="copy" size={13} />Copy link</button>
              <button className="btn ghost s danger" onClick={async () => { await api.del(`/api/v2/products/${product.id}/invites/${i.token}`); load(); }}>Revoke</button>
            </div>
          ))}
        </section>
      )}

      <section className="card pad sm t2 stack" style={{ gap: 6 }}>
        <b className="t1">Roles</b>
        {(Object.keys(ROLE_HELP) as Role[]).map((r) => <div key={r}><b style={{ textTransform: 'capitalize' }}>{r}</b>: {ROLE_HELP[r]}</div>)}
        <div>Organization owners and admins are admins of every product.</div>
      </section>
    </main>
  );
}
