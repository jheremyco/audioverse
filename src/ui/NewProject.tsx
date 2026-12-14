import { useState } from 'react';
import { useStore } from '../state/store';
import { makeTrack } from '../state/defaults';
import { Importer, type ImportItem } from './Importer';
import { Help, Icon } from './common';
import type { RenderMode, SpatialStyle } from '../types';

export function NewProject() {
  const settings = useStore((s) => s.settings);
  const [name, setName] = useState('Mi proyecto espacial');
  const [items, setItems] = useState<ImportItem[]>([]);
  const [mode, setMode] = useState<RenderMode>(settings.renderMode);
  const [style, setStyle] = useState<SpatialStyle>(settings.style);
  const busy = items.some((i) => i.status === 'loading' || i.status === 'queued');
  const ready = items.filter((i) => i.status === 'done');

  const create = () => {
    const st = useStore.getState();
    st.createProject(name.trim() || 'Proyecto sin nombre');
    st.update(
      (p) => {
        p.renderMode = mode;
        p.style = style;
        p.exportSettings.fileName = p.name;
        ready.forEach((it, i) => {
          const t = makeTrack({ name: it.name || it.result!.name, fileId: it.result!.fileId, fileName: it.result!.name, duration: it.result!.duration, index: i });
          t.color = it.color;
          p.tracks.push(t);
        });
      },
      { history: false },
    );
    const p = useStore.getState().project!;
    useStore.setState({ selectedTrackId: p.tracks[0]?.id ?? null, view: 'studio' });
    void st.save();
    void st.refreshProjects();
    st.toast(`Proyecto «${p.name}» creado con ${p.tracks.length} pista(s).`, 'success');
  };

  return (
    <div className="page" style={{ maxWidth: 1080 }}>
      <h1 style={{ fontSize: 26 }}>Nuevo proyecto</h1>
      <p className="muted">Asigna un nombre, importa tus pistas ya separadas y elige el motor espacial. Podrás cambiar todo después.</p>
      <div className="card" style={{ marginTop: 18 }}>
        <div className="grid2" style={{ gridTemplateColumns: '2fr 1fr 1fr', gap: 16 }}>
          <div className="field">
            <label htmlFor="pname">Nombre del proyecto</label>
            <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </div>
          <div className="field">
            <label>
              Motor de render <Help text="Estéreo: paneo izquierda-derecha convencional. 3D: PannerNode equal-power con distancia. Binaural: HRTF para auriculares (fuentes delante, detrás, arriba y abajo)." />
            </label>
            <select className="input" value={mode} onChange={(e) => setMode(e.target.value as RenderMode)}>
              <option value="binaural">Binaural HRTF (auriculares)</option>
              <option value="spatial3d">Espacial 3D (equal-power)</option>
              <option value="stereo">Paneo estéreo convencional</option>
            </select>
          </div>
          <div className="field">
            <label>
              Estilo <Help text="8D: movimientos en el plano horizontal, un movimiento activo por pista. 16D: elevación, todos los tipos de movimiento y combinación de varios movimientos simultáneos." />
            </label>
            <div className="seg">
              {(['8D', '16D'] as const).map((s) => (
                <button key={s} className={style === s ? 'on' : ''} onClick={() => setStyle(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Pistas</h3>
        <Importer items={items} setItems={setItems} />
        <div className="notice" style={{ marginTop: 14 }}>
          AUDIOVERSE no separa canciones: importa pistas que ya hayas preparado por separado (voz, coros, batería, bajo, etc.). Todas se alinean al segundo 0; podrás desplazar cada región en el editor.
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <span className="muted">{ready.length} pista(s) lista(s){busy ? ' · importando…' : ''}</span>
        <button className="btn primary lg" disabled={busy} onClick={create} data-testid="create-project">
          <Icon.studio /> {ready.length ? 'Crear proyecto y abrir el estudio' : 'Crear proyecto vacío'}
        </button>
      </div>
    </div>
  );
}
