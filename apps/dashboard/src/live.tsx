import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from './api';

/**
 * Live collaboration for one product: a server-sent event stream tells every open page what
 * changed (so it refetches) and who is looking at what (presence avatars, like in Figma).
 */
export interface PresenceUser { id: string; name: string; where: string[] }
type Listener = (scope: string) => void;
interface LiveCtx { presence: PresenceUser[]; connected: boolean; listen: (fn: Listener) => () => void; setWhere: (w: string) => void }
const Ctx = createContext<LiveCtx>({ presence: [], connected: false, listen: () => () => {}, setWhere: () => {} });

const clientId = Math.random().toString(36).slice(2) + Date.now().toString(36);

export function LiveProvider({ productId, meId, children }: { productId: string; meId: string; children: ReactNode }) {
  const [presence, setPresence] = useState<PresenceUser[]>([]);
  const [connected, setConnected] = useState(false);
  const listeners = useRef(new Set<Listener>());
  const where = useRef('');

  useEffect(() => {
    const es = new EventSource(`/api/v2/products/${productId}/stream?client=${clientId}`);
    es.onopen = () => {
      setConnected(true);
      if (where.current) api.post(`/api/v2/products/${productId}/presence`, { client: clientId, where: where.current }).catch(() => {});
      for (const l of listeners.current) l('*'); // catch up on anything missed while disconnected
    };
    es.onerror = () => setConnected(false);
    es.onmessage = (e) => {
      const m = JSON.parse(e.data) as { type: 'presence'; users: PresenceUser[] } | { type: 'change'; scope: string };
      if (m.type === 'presence') setPresence(m.users.filter((u) => u.id !== meId)); // everyone else; you know where you are
      else for (const l of listeners.current) l(m.scope);
    };
    return () => { es.close(); setPresence([]); setConnected(false); };
  }, [productId]);

  const listen = useCallback((fn: Listener) => { listeners.current.add(fn); return () => { listeners.current.delete(fn); }; }, []);
  const setWhere = useCallback((w: string) => {
    where.current = w;
    api.post(`/api/v2/products/${productId}/presence`, { client: clientId, where: w }).catch(() => {});
  }, [productId]);
  const value = useMemo(() => ({ presence, connected, listen, setWhere }), [presence, connected, listen, setWhere]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLive = () => useContext(Ctx);

/** Re-run `reload` whenever something in one of `scopes` changes (a scope ending in * matches a prefix). */
export function useLiveReload(scopes: string[], reload: () => void) {
  const { listen } = useContext(Ctx);
  const ref = useRef(reload); ref.current = reload;
  const key = scopes.join('|');
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = listen((scope) => {
      if (scope === '*' || scopes.some((s) => (s.endsWith('*') ? scope.startsWith(s.slice(0, -1)) : s === scope))) {
        clearTimeout(t); t = setTimeout(() => ref.current(), 150); // coalesce bursts
      }
    });
    return () => { off(); clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, listen]);
}

/** Tell others where I am, e.g. "flow:<id>". */
export function useWhere(where: string) {
  const { setWhere } = useContext(Ctx);
  useEffect(() => { setWhere(where); }, [where, setWhere]);
}
