import { createContext, useContext, useEffect, useState } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { api, type Project } from './api';
import Overview from './pages/Overview';
import Workspace from './pages/Workspace';
import Research from './pages/Research';
import Funnels from './pages/Funnels';
import Setup from './pages/Setup';

interface Ctx { project: Project | null; projects: Project[]; setProjectId: (id: string) => void; reloadProjects: () => void; days: number; setDays: (d: number) => void }
const ProjectCtx = createContext<Ctx>(null as unknown as Ctx);
export const useProject = () => useContext(ProjectCtx);

export default function App() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectIdState] = useState<string | null>(() => localStorage.getItem('jm_project'));
  const [days, setDays] = useState(30);
  const [error, setError] = useState('');

  const reloadProjects = () => api.get<Project[]>('/api/v1/projects').then(setProjects).catch((e) => setError(e.message));
  useEffect(() => { reloadProjects(); }, []);
  const setProjectId = (id: string) => { localStorage.setItem('jm_project', id); setProjectIdState(id); };
  const project = projects.find((p) => p.id === projectId) ?? projects[0] ?? null;

  return (
    <ProjectCtx.Provider value={{ project, projects, setProjectId, reloadProjects, days, setDays }}>
      <header className="topbar">
        <div className="brand">Journey Mapper</div>
        <nav className="tabs">
          <NavLink to="/" end>Screens</NavLink>
          <NavLink to="/funnels">Funnels</NavLink>
          <NavLink to="/research">Research</NavLink>
          <NavLink to="/setup">Install</NavLink>
        </nav>
        <div className="spacer" />
        {projects.length > 0 && (
          <label className="pick">
            <span className="sr">Project</span>
            <select value={project?.id ?? ''} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.client_name} · {p.name}</option>)}
            </select>
          </label>
        )}
        <label className="pick">
          <span className="sr">Date range</span>
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select>
        </label>
      </header>
      {error && <div className="banner">Can’t reach the API: {error}. Is it running on port 8787?</div>}
      {project ? (
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/screens/:id" element={<Workspace />} />
          <Route path="/funnels" element={<Funnels />} />
          <Route path="/research" element={<Research />} />
          <Route path="/setup" element={<Setup />} />
        </Routes>
      ) : !error && <main className="page"><p>Loading…</p></main>}
    </ProjectCtx.Provider>
  );
}
