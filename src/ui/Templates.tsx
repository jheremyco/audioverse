import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { db } from '../storage/db';
import { applyTemplate, BUILTIN_TEMPLATES, templateFromTrack, templateSummary, type TrackTemplate } from '../engine/templates';
import type { Track } from '../types';
import { confirmDialog, Help, Icon } from './common';

/** Plantillas predeterminadas + plantillas creadas por el usuario (guardadas en IndexedDB). */
export function TemplatesSection({ track }: { track: Track }) {
  const toast = useStore((s) => s.toast);
  const update = useStore((s) => s.update);
  const trackCount = useStore((s) => s.project?.tracks.length ?? 0);
  const [mine, setMine] = useState<TrackTemplate[]>([]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [opts, setOpts] = useState({ spatial: false, motions: false, mix: false });
  const [open, setOpen] = useState<'builtin' | 'mine' | null>('mine');

  const reload = () =>
    db
      .allTemplates()
      .then((t) => setMine(t.sort((a, b) => b.createdAt - a.createdAt)))
      .catch((e) => toast(String(e?.message ?? e), 'error'));
  useEffect(() => void reload(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const apply = async (tpl: TrackTemplate, all: boolean) => {
    if (all && !(await confirmDialog('Aplicar a todas las pistas', `¿Aplicar «${tpl.name}» a las ${trackCount} pistas? Puedes deshacerlo con Ctrl+Z.`))) return;
    update((p) => {
      for (const t of p.tracks) if (all || t.id === track.id) applyTemplate(t, tpl);
    });
    toast(`Plantilla «${tpl.name}» aplicada${all ? ' a todas las pistas' : ` a «${track.name}»`}.`, 'success');
  };

  const save = async () => {
    const n = name.trim();
    if (!n) return toast('Escribe un nombre para la plantilla.', 'error');
    const existing = mine.find((m) => m.name.toLowerCase() === n.toLowerCase());
    if (existing && !(await confirmDialog('Reemplazar plantilla', `Ya existe «${existing.name}». ¿Quieres sustituirla?`, { ok: 'Reemplazar' }))) return;
    const tpl = templateFromTrack(track, n, opts);
    if (existing) tpl.id = existing.id;
    await db.saveTemplate(tpl);
    setCreating(false);
    setName('');
    setOpen('mine');
    await reload();
    toast(`Plantilla «${n}» guardada. Ya puedes aplicarla a cualquier pista o proyecto.`, 'success');
  };

  const Item = ({ tpl }: { tpl: TrackTemplate }) => (
    <div className="tplitem" data-testid={`tpl-${tpl.name}`}>
      <div className="grow col" style={{ gap: 2 }}>
        <b>{tpl.name}</b>
        <span className="dim" style={{ fontSize: 10.5, lineHeight: 1.35 }}>{tpl.description ?? templateSummary(tpl)}</span>
      </div>
      <button className="btn sm primary" onClick={() => apply(tpl, false)} data-tip="Aplicar a la pista seleccionada">
        Aplicar
      </button>
      {trackCount > 1 && (
        <button className="btn sm" onClick={() => apply(tpl, true)} data-tip="Aplicar a todas las pistas">
          Todas
        </button>
      )}
      {!tpl.builtin && (
        <button
          className="iconbtn"
          style={{ width: 26, height: 26 }}
          aria-label="Eliminar plantilla"
          data-tip="Eliminar plantilla"
          onClick={async () => {
            if (await confirmDialog('Eliminar plantilla', `¿Eliminar «${tpl.name}»?`, { danger: true, ok: 'Eliminar' })) {
              await db.deleteTemplate(tpl.id);
              void reload();
            }
          }}
        >
          <Icon.trash />
        </button>
      )}
    </div>
  );

  return (
    <div className="insp-section" data-testid="templates">
      <header>
        <span>
          Plantillas <Help text="Una plantilla guarda la cadena de efectos (y si quieres, la posición espacial, los movimientos y el volumen/paneo) para reutilizarla en otras pistas y proyectos." />
        </span>
        <button className="btn sm" onClick={() => setCreating((v) => !v)} data-testid="new-template">
          <Icon.plus /> Crear plantilla
        </button>
      </header>
      <div className="body">
        {creating && (
          <div className="col" style={{ gap: 8, padding: 10, borderRadius: 8, border: '1px solid var(--violet)', background: 'rgba(139,92,246,.06)' }}>
            <span className="dim" style={{ fontSize: 11, lineHeight: 1.45 }}>
              Se guardarán los efectos actuales de «{track.name}». Elige qué más incluir:
            </span>
            <input
              className="input"
              placeholder="Nombre de la plantilla (p. ej. Mi voz 8D)"
              value={name}
              autoFocus
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') void save();
                if (e.key === 'Escape') setCreating(false);
              }}
              aria-label="Nombre de la plantilla"
            />
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked disabled /> Efectos
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={opts.spatial} onChange={(e) => setOpts({ ...opts, spatial: e.target.checked })} /> Posición espacial
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={opts.motions} onChange={(e) => setOpts({ ...opts, motions: e.target.checked })} /> Movimientos ({track.motions.length})
            </label>
            <label className="row" style={{ gap: 6 }}>
              <input type="checkbox" checked={opts.mix} onChange={(e) => setOpts({ ...opts, mix: e.target.checked })} /> Volumen y paneo
            </label>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
              <button className="btn sm" onClick={() => setCreating(false)}>
                Cancelar
              </button>
              <button className="btn sm primary" onClick={() => void save()} data-testid="save-template">
                <Icon.save /> Guardar plantilla
              </button>
            </div>
          </div>
        )}
        <button className="btn ghost sm" style={{ justifyContent: 'space-between' }} onClick={() => setOpen(open === 'mine' ? null : 'mine')}>
          <span>Mis plantillas ({mine.length})</span>
          <span>{open === 'mine' ? '▾' : '▸'}</span>
        </button>
        {open === 'mine' &&
          (mine.length ? (
            mine.map((t) => <Item key={t.id} tpl={t} />)
          ) : (
            <span className="dim" style={{ fontSize: 11, lineHeight: 1.45 }}>
              Aún no tienes plantillas. Ajusta los efectos de una pista y pulsa «Crear plantilla».
            </span>
          ))}
        <button className="btn ghost sm" style={{ justifyContent: 'space-between' }} onClick={() => setOpen(open === 'builtin' ? null : 'builtin')}>
          <span>Predeterminadas ({BUILTIN_TEMPLATES.length})</span>
          <span>{open === 'builtin' ? '▾' : '▸'}</span>
        </button>
        {open === 'builtin' && BUILTIN_TEMPLATES.map((t) => <Item key={t.id} tpl={t} />)}
      </div>
    </div>
  );
}
