import { createContext, useContext, useEffect, useState } from 'react';
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, type Project } from './api';
import Overview from './pages/Overview';
import Workspace from './pages/Workspace';
import Research from './pages/Research';
import Funnels from './pages/Funnels';
import Setup from './pages/Setup';
import { Icon, Logo, SelectBox, Toaster } from './ui';

interface Ctx {
  project: Project | null; projects: Project[]; setProjectId: (id: string) => void; reloadProjects: () => Promise<void>;
  days: number; setDays: (d: number) => void; toReview: number; setToReview: (n: number) => void;
}
const ProjectCtx = createContext<Ctx>(null as unknown as Ctx);
export const useProject = () => useContext(ProjectCtx);

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectIdState] = useState<string | null>(() => localStorage.getItem('sd_project'));
  const [days, setDaysState] = useState(() => Number(localStorage.getItem('sd_days')) || 30);
  const [toReview, setToReview] = useState(0);
  const [error, setError] = useState('');
  const { pathname } = useLocation();

  const reloadProjects = () => api.get<Project[]>('/api/v1/projects').then((p) => { setProjects(p); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { reloadProjects(); }, []);
  const setProjectId = (id: string) => { localStorage.setItem('sd_project', id); setProjectIdState(id); };
  const setDays = (d: number) => { localStorage.setItem('sd_days', String(d)); setDaysState(d); };
  const project = projects.find((p) => p.id === projectId) ?? projects[0] ?? null;

  // Badge on the Research nav item: notes matched to a screen that a person still has to confirm.
  useEffect(() => {
    if (!project) return;
    api.get<{ link_status: string }[]>(`/api/v1/projects/${project.id}/insights`)
      .then((r) => setToReview(r.filter((i) => i.link_status === 'suggested').length)).catch(() => {});
  }, [project?.id]);

  const live = !!project?.last_event_at && Date.now() - new Date(project.last_event_at).getTime() < 1000 * 60 * 60 * 24 * 2;

  return (
    <ProjectCtx.Provider value={{ project, projects, setProjectId, reloadProjects, days, setDays, toReview, setToReview }}>
      <div className="shell">
        <aside className="side">
          <Link to="/" className="logo"><Logo />SmartDesign</Link>
          {projects.length > 0 && (
            <div className="proj">
              <span className="lbl">Project</span>
              <SelectBox label="Project" value={project?.id ?? ''} onChange={setProjectId}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.client_name} · {p.name}</option>)}
              </SelectBox>
            </div>
          )}
          <nav className="nav" aria-label="Main">
            <NavLink to="/" end className={({ isActive }) => (isActive || pathname.startsWith('/screens') ? 'active' : '')}><Icon name="screens" />Screens</NavLink>
            <NavLink to="/funnels"><Icon name="funnel" />Funnels</NavLink>
            <NavLink to="/research"><Icon name="research" />Research{toReview > 0 && <span className="count" title="Notes waiting for review">{toReview}</span>}</NavLink>
            <NavLink to="/setup"><Icon name="code" />Install</NavLink>
          </nav>
          {project && (
            <div className="side-foot">
              <span className="row" style={{ gap: 8 }}><span className={`dot ${live ? '' : 'off'}`} />{live ? 'Receiving data' : 'No recent data'}</span>
              <span className="t3">{project.sessions.toLocaleString()} sessions recorded</span>
            </div>
          )}
        </aside>
        <div className="main">
          {error && <div className="banner"><Icon name="alert" />Can’t reach the SmartDesign API ({error}). Is <code>npm start</code> still running?</div>}
          {project ? (
            <Routes>
              <Route path="/" element={<Overview />} />
              <Route path="/screens/:id" element={<Workspace />} />
              <Route path="/funnels" element={<Funnels />} />
              <Route path="/research" element={<Research />} />
              <Route path="/setup" element={<Setup />} />
              <Route path="*" element={<main className="page"><div className="card empty">Page not found. <Link to="/">Back to screens</Link></div></main>} />
            </Routes>
          ) : !error && <main className="page"><div className="skel" style={{ height: 60 }} /><div className="skel" style={{ height: 300 }} /></main>}
        </div>
      </div>
      <Toaster />
    </ProjectCtx.Provider>
  );
}
