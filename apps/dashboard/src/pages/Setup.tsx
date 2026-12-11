import { useState, type ReactNode } from 'react';
import { API } from '../api';
import { useProject } from '../App';
import { Icon, toast } from '../ui';

function Code({ text, children }: { text: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <pre className="code">
      <button className="btn s copy" onClick={() => navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}>
        <Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy'}
      </button>
      {children}
    </pre>
  );
}

export default function Setup() {
  const { project, reloadProjects, setProjectId } = useProject();
  const [name, setName] = useState(''); const [client, setClient] = useState(''); const [err, setErr] = useState('');
  const p = project!;
  const snippet = `<script src="${API}/sdk/sd.js"\n        data-project-key="${p.public_key}"\n        data-endpoint="${API}" defer></script>`;
  const api2 = `// Single-page apps whose URLs don't describe the screen:\nSmartDesign.screen('checkout_payment');\n\n// Business events:\nSmartDesign.track('coupon_applied', { valid: false });`;
  const create = async () => {
    try {
      const res = await fetch(`${API}/api/v1/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, client_name: client }) });
      const np = await res.json();
      if (!res.ok) throw new Error(np.error);
      await reloadProjects(); setProjectId(np.id); setName(''); setClient(''); setErr('');
      toast(`Project “${np.name}” created`);
    } catch (e) { setErr((e as Error).message); }
  };
  const live = !!p.last_event_at;
  return (
    <main className="page narrow">
      <div className="ph">
        <div>
          <div className="eyebrow">{p.client_name} · {p.name}</div>
          <h1>Install SmartDesign</h1>
          <p className="lede">One script tag records screens, clicks, scroll depth and frustration. It never records what people type.</p>
        </div>
      </div>

      <section className="card">
        <div className="istep">
          <span className="n">1</span>
          <div>
            <h2>Add this tag to every page, just before &lt;/head&gt;</h2>
            <Code text={snippet}>
              <span className="tk">&lt;script</span> src=<span className="ts">"{API}/sdk/sd.js"</span>{'\n'}        data-project-key=<span className="ts">"{p.public_key}"</span>{'\n'}        data-endpoint=<span className="ts">"{API}"</span> defer<span className="tk">&gt;&lt;/script&gt;</span>
            </Code>
            <p className="sm t2" style={{ marginTop: 10 }}>The key can only send events, never read data. Add <code>data-sd-mask</code> to any element whose text must not be captured.</p>
          </div>
        </div>
        <div className="istep">
          <span className="n">2</span>
          <div>
            <h2>Optional: name screens and send events</h2>
            <Code text={api2}>
              <span className="tc">// Single-page apps whose URLs don't describe the screen:</span>{'\n'}SmartDesign.screen(<span className="ts">'checkout_payment'</span>);{'\n\n'}<span className="tc">// Business events:</span>{'\n'}SmartDesign.track(<span className="ts">'coupon_applied'</span>, {'{'} valid: <span className="tk">false</span> {'}'});
            </Code>
          </div>
        </div>
        <div className="istep">
          <span className={`n ${live ? 'done' : ''}`}>{live ? <Icon name="check" /> : 3}</span>
          <div>
            <h2>Check it works</h2>
            <p className="t2" style={{ marginTop: 6 }}>
              {live ? <>Connected. Last event received {new Date(p.last_event_at!).toLocaleString()} · {p.sessions.toLocaleString()} sessions so far.</> : 'Waiting for the first event. Open the site, click around, then refresh this page.'}
            </p>
          </div>
        </div>
      </section>

      <section className="card">
        <div className="card-h"><div><h2>New project</h2><div className="sub">One project per website or app you track. Each gets its own tag.</div></div></div>
        <div className="card-b stack" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
            <label className="field grow">Client<input placeholder="e.g. Acme Bank" value={client} onChange={(e) => setClient(e.target.value)} /></label>
            <label className="field grow">Project<input placeholder="e.g. Mobile web" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="btn pri" disabled={!name || !client} onClick={create}>Create project</button>
          </div>
          {err && <div className="err">{err}</div>}
        </div>
      </section>
    </main>
  );
}
