import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Activity } from '../api';
import { useProduct } from '../App';
import { useLiveReload, useWhere } from '../live';
import { Avatar, Empty, timeAgo } from '../ui';

export default function ActivityPage() {
  const { product, to } = useProduct();
  const [items, setItems] = useState<Activity[] | null>(null);
  useWhere('activity');
  const load = () => api.get<Activity[]>(`/api/v2/products/${product.id}/activity`).then(setItems).catch(() => setItems([]));
  useEffect(() => { load(); }, [product.id]);
  useLiveReload(['activity'], load);
  const byDay = new Map<string, Activity[]>();
  for (const a of items ?? []) { const k = new Date(a.created_at).toDateString(); byDay.set(k, [...(byDay.get(k) ?? []), a]); }
  return (
    <main className="page narrow">
      <div className="ph"><div><div className="eyebrow">{product.name}</div><h1>Activity</h1><p className="lede">Everything the team changed in this product, newest first.</p></div></div>
      {!items && <div className="skel" style={{ height: 240 }} />}
      {items && items.length === 0 && <div className="card"><Empty icon="activity" title="Nothing yet" /></div>}
      {[...byDay.entries()].map(([day, list]) => (
        <section key={day} className="stack" style={{ gap: 8 }}>
          <h3 className="t2">{new Date(day).toDateString() === new Date().toDateString() ? 'Today' : new Date(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
          <div className="card">
            {list.map((a) => (
              <div key={a.id} className="act">
                <Avatar id={a.actor_id ?? a.id} name={a.actor ?? 'Someone'} size={28} />
                <div className="grow sm"><b>{a.actor ?? 'Someone'}</b> {a.link ? <Link to={to(a.link)}>{a.summary}</Link> : a.summary}</div>
                <span className="xs t3">{timeAgo(a.created_at)}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
