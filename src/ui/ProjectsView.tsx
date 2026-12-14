import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { fmtDate, fmtTime } from '../util';
import { confirmDialog, Icon } from './common';

export function ProjectsView() {
  const projects = useStore((s) => s.projects);
  const st = useStore.getState;
  const current = useStore((s) => s.project?.id);
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  useEffect(() => void st().refreshProjects(), [st]);
  const list = projects.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="page">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1 style={{ fontSize: 26 }}>Proyectos guardados</h1>
          <p className="muted">Se guardan en este navegador (IndexedDB) junto con los archivos de audio originales.</p>
        </div>
        <button className="btn primary" onClick={() => st().setView('new')}>
          <Icon.plus /> Nuevo proyecto
        </button>
      </div>
      <input className="input" placeholder="Buscar proyecto…" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 300, margin: '10px 0 14px' }} />
      {list.length === 0 ? (
        <div className="empty">No hay proyectos{q ? ' que coincidan' : ''}.</div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          <table className="simple">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Pistas</th>
                <th>Duración</th>
                <th>Creado</th>
                <th>Última modificación</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td>
                    {editing === p.id ? (
                      <input
                        className="input"
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onBlur={() => {
                          if (name.trim()) void st().renameProject(p.id, name.trim());
                          setEditing(null);
                        }}
                        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                      />
                    ) : (
                      <b style={{ cursor: 'pointer' }} onClick={() => st().openProject(p.id)}>
                        {p.name} {current === p.id && <span className="tag">abierto</span>}
                      </b>
                    )}
                  </td>
                  <td>{p.trackCount}</td>
                  <td>{fmtTime(p.duration, false)}</td>
                  <td className="muted">{fmtDate(p.createdAt)}</td>
                  <td className="muted">{fmtDate(p.updatedAt)}</td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      <button className="btn sm primary" onClick={() => st().openProject(p.id)}>
                        Abrir
                      </button>
                      <button
                        className="iconbtn"
                        data-tip="Renombrar"
                        onClick={() => {
                          setEditing(p.id);
                          setName(p.name);
                        }}
                      >
                        <Icon.edit />
                      </button>
                      <button className="iconbtn" data-tip="Duplicar (comparte los mismos archivos originales)" onClick={() => st().duplicateProject(p.id)}>
                        <Icon.copy />
                      </button>
                      <button
                        className="iconbtn"
                        data-tip="Eliminar proyecto"
                        onClick={async () => {
                          if (await confirmDialog('Eliminar proyecto', `¿Eliminar «${p.name}» de forma permanente? Los archivos de audio que no use otro proyecto también se borrarán del almacenamiento del navegador. Esta acción no se puede deshacer.`, { danger: true, ok: 'Eliminar' })) {
                            await st().deleteProject(p.id);
                            st().toast('Proyecto eliminado.');
                          }
                        }}
                      >
                        <Icon.trash />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
