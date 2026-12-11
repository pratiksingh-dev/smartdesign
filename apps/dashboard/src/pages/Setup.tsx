import { useState } from 'react';
import { API } from '../api';
import { useProject } from '../App';

export default function Setup() {
  const { project, reloadProjects, setProjectId } = useProject();
  const [name, setName] = useState(''); const [client, setClient] = useState(''); const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const snippet = `<script src="${API}/sdk/jm.js"\n        data-project-key="${project!.public_key}"\n        data-endpoint="${API}" defer></script>`;
  const create = async () => {
    try {
      const res = await fetch(`${API}/api/v1/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, client_name: client }) });
      const p = await res.json();
      if (!res.ok) throw new Error(p.error);
      await reloadProjects(); setProjectId(p.id); setName(''); setClient('');
    } catch (e) { setErr((e as Error).message); }
  };
  return (
    <main className="page stack" style={{ maxWidth: 900 }}>
      <h1>Install on {project!.name}</h1>
      <section className="card stack" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>1. Add this tag to every page, before &lt;/head&gt;</h2>
        <pre className="code">{snippet}</pre>
        <div><button className="btn sm" onClick={() => navigator.clipboard.writeText(snippet).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy snippet'}</button></div>
        <p className="muted small" style={{ margin: 0 }}>The key can only send events; it can’t read any data. Input values are never recorded. Add <code>data-jm-mask</code> to any element whose text must not be captured.</p>
      </section>
      <section className="card stack" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>2. Optional: name screens and track events</h2>
        <pre className="code">{`// Single-page apps whose URLs don't describe the screen:
JourneyMapper.screen('checkout_payment');

// Business events, e.g. for funnels later:
JourneyMapper.track('coupon_applied', { valid: false });`}</pre>
      </section>
      <section className="card stack" style={{ gap: 10 }}>
        <h2 style={{ margin: 0 }}>3. Check it works</h2>
        <p style={{ margin: 0 }}>{project!.last_event_at ? <>Last event received {new Date(project!.last_event_at).toLocaleString()} · {project!.sessions} sessions so far.</> : 'No events yet. Open the site and click around, then refresh this page.'}</p>
      </section>
      <section className="card stack" style={{ gap: 8 }}>
        <h2 style={{ margin: 0 }}>New project</h2>
        <div className="row" style={{ gap: 8 }}>
          <input aria-label="Client name" placeholder="Client, e.g. Acme Bank" value={client} onChange={(e) => setClient(e.target.value)} />
          <input aria-label="Project name" placeholder="Project, e.g. Mobile web" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn sm pri" disabled={!name || !client} onClick={create}>Create</button>
        </div>
        {err && <div className="err">{err}</div>}
      </section>
    </main>
  );
}
