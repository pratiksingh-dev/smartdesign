import { useEffect, useRef, useState } from 'react';
import { api, can, type Comment, type Member } from '../api';
import { useProduct, useSession } from '../App';
import { useLiveReload } from '../live';
import { Avatar, Icon, timeAgo, toast } from '../ui';

/** Comment threads on a flow or a step. Anyone with access (viewers too) can comment; @name notifies. */
export default function Comments({ type, id, title = 'Comments' }: { type: 'flow' | 'step'; id: string; title?: string }) {
  const { me } = useSession();
  const { product } = useProduct();
  const [items, setItems] = useState<Comment[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [showResolved, setShowResolved] = useState(false);
  const load = () => api.get<Comment[]>(`/api/v2/comments?target_type=${type}&target_id=${id}`).then(setItems).catch(() => setItems([]));
  useEffect(() => { setItems(null); load(); }, [type, id]);
  useEffect(() => { api.get<{ members: Member[] }>(`/api/v2/products/${product.id}/members`).then((r) => setMembers(r.members)).catch(() => {}); }, [product.id]);
  useLiveReload([`comments:${id}`], load);

  const threads = (items ?? []).filter((c) => !c.parent_id);
  const open = threads.filter((c) => !c.resolved_at), resolved = threads.filter((c) => c.resolved_at);
  const replies = (pid: string) => (items ?? []).filter((c) => c.parent_id === pid);

  const post = async (body: string, mentions: string[], parent_id?: string) => {
    await api.post('/api/v2/comments', { target_type: type, target_id: id, body, mentions, parent_id });
    await load();
  };
  const resolve = async (c: Comment, resolved: boolean) => { await api.patch(`/api/v2/comments/${c.id}`, { resolved }); await load(); toast(resolved ? 'Thread resolved' : 'Thread reopened'); };
  const remove = async (c: Comment) => { if (!confirm('Delete this comment?')) return; await api.del(`/api/v2/comments/${c.id}`); await load(); };

  const tp = { replies, members, post, resolve, remove };
  return (
    <section className="card comments" aria-label={title}>
      <div className="card-h"><h2>{title}{open.length > 0 && <span className="t3" style={{ fontWeight: 500 }}> · {open.length} open</span>}</h2></div>
      <div className="card-b stack" style={{ gap: 14 }}>
        <Composer members={members} placeholder="Comment, or @mention a teammate…" onSend={(b, m) => post(b, m)} />
        {!items && <div className="skel" style={{ height: 60 }} />}
        {items && threads.length === 0 && <p className="t3 sm">No comments yet. Questions and decisions about this {type} go here, so the whole team sees them.</p>}
        {open.map((c) => <Thread key={c.id} c={c} {...tp} />)}
        {resolved.length > 0 && <button className="btn ghost s" style={{ alignSelf: 'flex-start' }} onClick={() => setShowResolved(!showResolved)}>{showResolved ? 'Hide' : 'Show'} {resolved.length} resolved</button>}
        {showResolved && resolved.map((c) => <Thread key={c.id} c={c} {...tp} />)}
      </div>
    </section>
  );
}

interface ThreadProps { replies: (id: string) => Comment[]; members: Member[]; post: (b: string, m: string[], parent?: string) => Promise<void>; resolve: (c: Comment, r: boolean) => Promise<void>; remove: (c: Comment) => Promise<void> }
function Thread({ c, replies, members, post, resolve, remove }: { c: Comment } & ThreadProps) {
  const { me } = useSession();
  const { product } = useProduct();
  const [replying, setReplying] = useState(false);
  const canResolve = can(product.role, 'editor') || c.author_id === me.user.id;
  return (
    <div className={`thread${c.resolved_at ? ' resolved' : ''}`}>
      <Msg c={c} mine={c.author_id === me.user.id} admin={product.role === 'admin'} onDelete={() => remove(c)} />
      {replies(c.id).map((r) => <Msg key={r.id} c={r} reply mine={r.author_id === me.user.id} admin={product.role === 'admin'} onDelete={() => remove(r)} />)}
      <div className="row" style={{ gap: 4, paddingLeft: 36 }}>
        {!c.resolved_at && <button className="btn ghost s" onClick={() => setReplying(!replying)}>Reply</button>}
        {canResolve && <button className="btn ghost s" onClick={() => resolve(c, !c.resolved_at)}><Icon name={c.resolved_at ? 'refresh' : 'check'} size={14} />{c.resolved_at ? 'Reopen' : 'Resolve'}</button>}
      </div>
      {replying && <div style={{ paddingLeft: 36 }}><Composer members={members} placeholder="Reply…" autoFocus onSend={async (b, m) => { await post(b, m, c.id); setReplying(false); }} /></div>}
    </div>
  );
}

function Msg({ c, reply, mine, admin, onDelete }: { c: Comment; reply?: boolean; mine: boolean; admin: boolean; onDelete: () => void }) {
  return (
    <div className={`msg${reply ? ' reply' : ''}`}>
      <Avatar id={c.author_id ?? c.id} name={c.author ?? 'Deleted user'} size={26} />
      <div className="grow">
        <div className="row" style={{ gap: 6 }}>
          <b className="sm">{c.author ?? 'Deleted user'}</b><span className="xs t3">{timeAgo(c.created_at)}</span>
          {(mine || admin) && <button className="btn ghost s icon-only" style={{ marginLeft: 'auto' }} onClick={onDelete} aria-label="Delete comment"><Icon name="trash" size={13} /></button>}
        </div>
        <p className="sm msg-body">{highlight(c.body)}</p>
      </div>
    </div>
  );
}

const highlight = (s: string) => s.split(/(@[\p{L}][\p{L}\p{N}._-]*(?:\s[\p{Lu}][\p{L}]*)?)/u).map((part, i) => (part.startsWith('@') ? <span key={i} className="mention">{part}</span> : part));

function Composer({ members, onSend, placeholder, autoFocus }: { members: Member[]; onSend: (body: string, mentions: string[]) => Promise<void>; placeholder: string; autoFocus?: boolean }) {
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [picked, setPicked] = useState<Member[]>([]);
  const [hi, setHi] = useState(0);
  const ta = useRef<HTMLTextAreaElement>(null);
  const options = query === null ? [] : members.filter((m) => m.id !== me.user.id && (m.name + ' ' + m.email).toLowerCase().includes(query.toLowerCase())).slice(0, 6);

  const onChange = (v: string) => {
    setBody(v);
    const caret = ta.current?.selectionStart ?? v.length;
    const m = v.slice(0, caret).match(/(?:^|\s)@([\p{L}\p{N}._-]*)$/u);
    setQuery(m ? m[1] : null); setHi(0);
  };
  const pick = (m: Member) => {
    const caret = ta.current?.selectionStart ?? body.length;
    const before = body.slice(0, caret).replace(/@([\p{L}\p{N}._-]*)$/u, `@${m.name} `);
    setBody(before + body.slice(caret)); setPicked((p) => (p.some((x) => x.id === m.id) ? p : [...p, m])); setQuery(null);
    requestAnimationFrame(() => { ta.current?.focus(); ta.current?.setSelectionRange(before.length, before.length); });
  };
  const send = async () => {
    const text = body.trim(); if (!text || busy) return;
    setBusy(true);
    try { await onSend(text, picked.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id)); setBody(''); setPicked([]); }
    catch (e) { toast((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="composer">
      <textarea ref={ta} rows={2} placeholder={placeholder} value={body} autoFocus={autoFocus} aria-label={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (options.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % options.length); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + options.length) % options.length); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(options[hi]); return; }
            if (e.key === 'Escape') { setQuery(null); return; }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
        }} />
      {options.length > 0 && (
        <div className="mention-pop card" role="listbox">
          {options.map((m, i) => (
            <button key={m.id} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); pick(m); }}>
              <Avatar id={m.id} name={m.name} size={22} /><span>{m.name}</span><span className="xs t3">{m.email}</span>
            </button>
          ))}
        </div>
      )}
      <div className="row between">
        <span className="xs t3">⌘/Ctrl + Enter to send · @ to mention</span>
        <button className="btn pri s" disabled={!body.trim() || busy} onClick={send}>Send</button>
      </div>
    </div>
  );
}
