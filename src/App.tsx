import { useEffect } from 'react';
import { useStore, type View } from './state/store';
import { collectGarbage } from './storage/db';
import { ConfirmLayer, Icon, Logo, TooltipLayer } from './ui/common';
import { Dashboard } from './ui/Dashboard';
import { NewProject } from './ui/NewProject';
import { Studio } from './ui/Studio';
import { Library } from './ui/Library';
import { ProjectsView } from './ui/ProjectsView';
import { SettingsView } from './ui/SettingsView';
import { Tutorial } from './ui/Tutorial';

const NAV: { view: View; label: string; icon: keyof typeof Icon; needsProject?: boolean }[] = [
  { view: 'dashboard', label: 'Inicio', icon: 'home' },
  { view: 'new', label: 'Nuevo proyecto', icon: 'plus' },
  { view: 'studio', label: 'Estudio multipista (requiere un proyecto abierto)', icon: 'studio', needsProject: true },
  { view: 'library', label: 'Biblioteca de movimientos', icon: 'library' },
  { view: 'projects', label: 'Proyectos guardados', icon: 'folder' },
];

export default function App() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const project = useStore((s) => s.project);
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  const loading = useStore((s) => s.loading);
  const refresh = useStore((s) => s.refreshProjects);

  useEffect(() => {
    refresh()
      // archivos importados en un proyecto que nunca se llegó a crear
      .then(() => collectGarbage())
      .catch((e) => useStore.getState().toast(String(e?.message ?? e), 'error'));
    const before = (e: BeforeUnloadEvent) => {
      if (useStore.getState().saveState === 'dirty') {
        void useStore.getState().save();
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [refresh]);

  return (
    <div className="app">
      <nav className="sidebar">
        <Logo />
        {NAV.map((n) => {
          const I = Icon[n.icon];
          return (
            <button
              key={n.view}
              className={`navbtn ${view === n.view ? 'active' : ''}`}
              data-tip={n.label}
              aria-label={n.label}
              disabled={n.needsProject && !project}
              onClick={() => setView(n.view)}
            >
              <I />
            </button>
          );
        })}
        <div style={{ flex: 1 }} />
        <button className={`navbtn ${view === 'settings' ? 'active' : ''}`} data-tip="Configuración" aria-label="Configuración" onClick={() => setView('settings')}>
          <Icon.settings />
        </button>
      </nav>
      <main className="main">
        {view === 'dashboard' && <Dashboard />}
        {view === 'new' && <NewProject />}
        {view === 'studio' && project && <Studio />}
        {view === 'library' && <Library />}
        {view === 'projects' && <ProjectsView />}
        {view === 'settings' && <SettingsView />}
      </main>
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role="status">
            <span className="grow">{t.text}</span>
            <button className="iconbtn" style={{ width: 22, height: 22 }} onClick={() => dismiss(t.id)} aria-label="Cerrar">
              <Icon.x />
            </button>
          </div>
        ))}
      </div>
      {loading && (
        <div className="loading-screen">
          <div className="col" style={{ alignItems: 'center' }}>
            <div className="spinner" />
            <span className="muted">{loading}</span>
          </div>
        </div>
      )}
      <Tutorial />
      <TooltipLayer />
      <ConfirmLayer />
    </div>
  );
}
