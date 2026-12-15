import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { projectDuration } from '../engine/evaluate';
import { sortPoints } from '../engine/automation';
import { makeTrack } from '../state/defaults';
import { fmtTime, uid } from '../util';
import { Icon, Modal, useMedia } from './common';
import { Timeline } from './Timeline';
import { Inspector } from './Inspector';
import { SpatialView } from './SpatialView';
import { ExportDialog } from './ExportDialog';
import { Importer, type ImportItem } from './Importer';
import { transport, usePlaying, useRaf } from './transport';

export function Studio() {
  const project = useStore((s) => s.project)!;
  const saveState = useStore((s) => s.saveState);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const bypass = useStore((s) => s.bypass);
  const exportOpen = useStore((s) => s.exportOpen);
  const playing = usePlaying();
  const clockRef = useRef<HTMLDivElement>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [showBottom, setShowBottom] = useState(true);
  const narrow = useMedia('(max-width: 1000px)');
  const [mtab, setMtab] = useState<'edit' | 'insp' | 'viz'>('edit');
  const openLanes = useStore((s) => s.openLanes);
  // en móvil, abrir un carril de automatización lleva a la vista de pistas
  const lanesKey = JSON.stringify(openLanes);
  useEffect(() => {
    if (narrow) setMtab('edit');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lanesKey]);
  const st = useStore.getState;

  useRaf(() => {
    if (clockRef.current) clockRef.current.textContent = fmtTime(getEngine().getTime());
  });

  // atajos de teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement;
      if (tgt.closest('input:not([type=range]):not([type=checkbox]):not([type=radio]),textarea,select') || document.querySelector('.overlay')) return;
      const mod = e.ctrlKey || e.metaKey;
      const s = st();
      if (e.code === 'Space') {
        e.preventDefault();
        void transport.toggle();
      } else if (e.key === 'Home' || e.key === 'Enter') {
        e.preventDefault();
        transport.seek(0);
      } else if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.shiftKey ? s.redo() : s.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void s.save().then(() => s.toast('Proyecto guardado.', 'success'));
      } else if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        s.setExportOpen(true);
      } else if (mod && e.key.toLowerCase() === 'c') {
        const ps = s.pointSel;
        const tr = s.project?.tracks.find((t) => t.id === ps?.trackId);
        if (ps && tr && ps.ids.length) {
          const pts = sortPoints(tr.lanes[ps.lane].points.filter((p) => ps.ids.includes(p.id)));
          const t0 = pts[0].t;
          s.setClipboard({ lane: ps.lane, points: pts.map(({ t, v, curve }) => ({ t: t - t0, v, curve })) });
          s.toast(`${pts.length} punto(s) copiados.`);
        }
      } else if (mod && e.key.toLowerCase() === 'v') {
        const cb = s.clipboard;
        const trackId = s.selectedTrackId;
        if (cb && trackId) {
          const at = getEngine().getTime();
          const newPts = cb.points.map((p) => ({ ...p, id: uid('k'), t: p.t + at }));
          s.update((p) => {
            const tr = p.tracks.find((t) => t.id === trackId);
            if (!tr) return;
            const end = at + (cb.points[cb.points.length - 1]?.t ?? 0);
            tr.lanes[cb.lane].points = sortPoints([...tr.lanes[cb.lane].points.filter((q) => q.t < at - 1e-6 || q.t > end + 1e-6), ...newPts]);
          });
          s.setOpenLane(trackId, cb.lane);
          s.select({ pointSel: { trackId, lane: cb.lane, ids: newPts.map((p) => p.id) } });
          s.toast(`${newPts.length} punto(s) pegados en ${fmtTime(at)}.`);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const ps = s.pointSel;
        if (ps && ps.ids.length) {
          s.update((p) => {
            const tr = p.tracks.find((t) => t.id === ps.trackId);
            if (tr) tr.lanes[ps.lane].points = tr.lanes[ps.lane].points.filter((q) => !ps.ids.includes(q.id));
          });
          s.select({ pointSel: null });
        } else if (s.selectedClipId) {
          const id = s.selectedClipId;
          s.update((p) => p.tracks.forEach((t) => (t.motions = t.motions.filter((m) => m.id !== id))));
          s.select({ selectedClipId: null });
        }
      } else if (!mod && (e.key === 'm' || e.key === 'M' || e.key === 's' || e.key === 'S') && s.selectedTrackId) {
        const id = s.selectedTrackId;
        const k = e.key.toLowerCase();
        s.update((p) => {
          const t = p.tracks.find((x) => x.id === id);
          if (t) k === 'm' ? (t.mute = !t.mute) : (t.solo = !t.solo);
        });
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        transport.seek(getEngine().getTime() + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1));
      } else if (e.key.toLowerCase() === 'b' && !mod) {
        s.setBypass(!s.bypass);
      } else if (e.key === 'Escape') {
        s.select({ pointSel: null, selectedClipId: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [st]);

  const duration = projectDuration(project);

  return (
    <div className="studio">
      <div className="topbar">
        <button className="iconbtn" onClick={() => st().closeProject()} data-tip="Cerrar proyecto y volver al inicio" aria-label="Cerrar proyecto">
          <Icon.home />
        </button>
        <div className="col" style={{ gap: 0 }}>
          <span className="pname">{project.name}</span>
          <span className="dim" style={{ fontSize: 10 }}>
            {project.tracks.length} pistas · {fmtTime(duration, false)} · {project.style} · {project.renderMode === 'binaural' ? 'Binaural HRTF' : project.renderMode === 'spatial3d' ? '3D' : 'Estéreo'}
          </span>
        </div>
        <div className="transport" style={{ marginLeft: 12 }}>
          <button className="tbtn" onClick={() => transport.seek(0)} data-tip="Saltar al inicio (Inicio)" aria-label="Inicio">
            <Icon.start />
          </button>
          <button className="tbtn play" onClick={() => void transport.toggle()} data-tip="Reproducir / Pausa (Espacio)" aria-label={playing ? 'Pausa' : 'Reproducir'} data-testid="play">
            {playing ? <Icon.pause /> : <Icon.play />}
          </button>
          <button className="tbtn" onClick={() => transport.stop()} data-tip="Detener y volver al inicio" aria-label="Detener">
            <Icon.stop />
          </button>
        </div>
        <div className="clock" ref={clockRef} data-testid="clock">
          0:00.000
        </div>
        <button
          className={`btn sm ${bypass ? '' : 'primary'}`}
          onClick={() => st().setBypass(!bypass)}
          data-tip="Comparar A/B: alterna entre el audio ORIGINAL (sin efectos ni espacialización) y el PROCESADO, sin cortar la reproducción (tecla B)"
          data-testid="ab"
        >
          <Icon.headphones /> <span className="bt">{bypass ? 'A · Original' : 'B · Procesado'}</span>{narrow ? (bypass ? 'A' : 'B') : ''}
        </button>
        <div className="grow" />
        <button className="iconbtn" onClick={() => st().undo()} disabled={!past} data-tip="Deshacer (Ctrl+Z)" aria-label="Deshacer">
          <Icon.undo />
        </button>
        <button className="iconbtn" onClick={() => st().redo()} disabled={!future} data-tip="Rehacer (Ctrl+Y)" aria-label="Rehacer">
          <Icon.redo />
        </button>
        <button className="btn sm" onClick={() => void st().save().then(() => st().toast('Proyecto guardado.', 'success'))} data-tip="Guardar (Ctrl+S). El guardado automático está activo.">
          <Icon.save /> <span className="bt">{saveState === 'saved' ? 'Guardado' : saveState === 'saving' ? 'Guardando…' : saveState === 'error' ? 'Error' : 'Guardar'}</span>
        </button>
        <button className="btn sm" onClick={() => setImportOpen(true)} data-tip="Añadir más pistas al proyecto">
          <Icon.upload /> <span className="bt">Importar pistas</span>
        </button>
        {!narrow && (
          <button className="btn sm" onClick={() => setShowBottom((v) => !v)} data-tip="Mostrar/ocultar visualizador y medidores">
            <Icon.orbit /> Visualizador
          </button>
        )}
        <button className="btn primary sm" onClick={() => st().setExportOpen(true)} disabled={!project.tracks.length} data-tip="Exportar mezcla (Ctrl+E)" data-testid="open-export">
          <Icon.download /> <span className="bt">Exportar</span>
        </button>
      </div>
      {narrow && (
        <div className="mtabs" role="tablist">
          {(
            [
              ['edit', 'Pistas'],
              ['insp', 'Ajustes de pista'],
              ['viz', 'Visualizador'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={mtab === k ? 'on' : ''} onClick={() => setMtab(k)}>
              {l}
            </button>
          ))}
        </div>
      )}
      {narrow ? (
        <div className="studio-body">
          {mtab === 'edit' && (
            <div className="studio-left on">
              <Timeline />
            </div>
          )}
          {mtab === 'viz' && (
            <div className="bottom on">
              <SpatialView project={project} />
              <Meters />
            </div>
          )}
          {mtab === 'insp' && <Inspector className="on" />}
        </div>
      ) : (
        <div className="studio-body">
          <div className={`studio-left ${showBottom ? '' : 'nobottom'}`}>
            <Timeline />
            {showBottom && (
              <div className="bottom">
                <SpatialView project={project} />
                <Meters />
              </div>
            )}
          </div>
          <Inspector />
        </div>
      )}
      {exportOpen && <ExportDialog onClose={() => st().setExportOpen(false)} />}
      {importOpen && <ImportModal onClose={() => setImportOpen(false)} />}
    </div>
  );
}

function ImportModal({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<ImportItem[]>([]);
  const count = useStore((s) => s.project?.tracks.length ?? 0);
  const busy = items.some((i) => i.status === 'loading' || i.status === 'queued');
  const ready = items.filter((i) => i.status === 'done');
  const add = () => {
    useStore.getState().update((p) => {
      ready.forEach((it, i) => {
        const t = makeTrack({ name: it.name, fileId: it.result!.fileId, fileName: it.result!.name, duration: it.result!.duration, index: count + i });
        t.color = it.color;
        p.tracks.push(t);
      });
    });
    useStore.getState().toast(`${ready.length} pista(s) añadidas.`, 'success');
    onClose();
  };
  return (
    <Modal onClose={() => !busy && onClose()}>
      <h2>Importar pistas</h2>
      <p className="muted">Las nuevas pistas se añaden al final y empiezan en el segundo 0.</p>
      <Importer items={items} setItems={setItems} colorOffset={count} />
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button className="btn primary" disabled={busy || !ready.length} onClick={add}>
          Añadir {ready.length} pista(s)
        </button>
      </div>
    </Modal>
  );
}

/** Medidores de nivel del máster (pico + RMS) y del indicador de saturación. */
function Meters() {
  const refs = {
    l: useRef<HTMLDivElement>(null),
    r: useRef<HTMLDivElement>(null),
    pl: useRef<HTMLDivElement>(null),
    pr: useRef<HTMLDivElement>(null),
    rl: useRef<HTMLDivElement>(null),
    rr: useRef<HTMLDivElement>(null),
    txt: useRef<HTMLSpanElement>(null),
  };
  const [clip, setClip] = useState(false);
  const project = useStore((s) => s.project)!;
  const update = useStore((s) => s.update);
  const hold = useRef({ l: 0, r: 0, tl: 0, tr: 0, max: -Infinity });
  const H = 170;
  const toPct = (v: number) => Math.max(0, Math.min(1, (20 * Math.log10(v + 1e-9) + 60) / 63));
  useRaf((now) => {
    const lv = getEngine().getLevels();
    const [l, r] = lv.master;
    const h = hold.current;
    if (l > h.l || now - h.tl > 1500) ((h.l = l), (h.tl = now));
    if (r > h.r || now - h.tr > 1500) ((h.r = r), (h.tr = now));
    const set = (el: HTMLDivElement | null, v: number, prop: 'height' | 'bottom') => el && (el.style[prop] = `${toPct(v) * 100}%`);
    set(refs.l.current, l, 'height');
    set(refs.r.current, r, 'height');
    set(refs.pl.current, h.l, 'bottom');
    set(refs.pr.current, h.r, 'bottom');
    set(refs.rl.current, lv.masterRms[0], 'height');
    set(refs.rr.current, lv.masterRms[1], 'height');
    const pk = Math.max(l, r);
    if (pk >= 0.999) setClip(true);
    h.max = Math.max(h.max, pk);
    if (refs.txt.current) refs.txt.current.textContent = `${(20 * Math.log10(Math.max(h.l, h.r) + 1e-9)).toFixed(1)} dB`;
  });
  return (
    <div className="meters">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="lbl">Máster</span>
        <span ref={refs.txt} className="dim" style={{ fontSize: 11, fontFamily: 'ui-monospace, monospace' }} />
      </div>
      <div className="row" style={{ alignItems: 'stretch', gap: 10 }}>
        <div className="col" style={{ gap: 4, alignItems: 'center' }}>
          <div className={`clipled ${clip ? 'on' : ''}`} onClick={() => setClip(false)} data-tip="Indicador de saturación (clic para reiniciar)" />
          <div className="row" style={{ gap: 3 }}>
            {(['l', 'r'] as const).map((c) => (
              <div key={c} className="meter" style={{ height: H, ['--h' as string]: H + 'px' }}>
                <div className="fill" ref={refs[c]} style={{ height: 0, opacity: 0.9 }} />
                <div ref={c === 'l' ? refs.rl : refs.rr} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(255,255,255,.18)', height: 0 }} />
                <div className="pk" ref={c === 'l' ? refs.pl : refs.pr} />
              </div>
            ))}
          </div>
          <span className="dim" style={{ fontSize: 10 }}>L R</span>
        </div>
        <div className="col" style={{ justifyContent: 'space-between', fontSize: 9, color: '#4a5068', height: H, marginTop: 10 }}>
          {[0, -6, -12, -24, -36, -48, -60].map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <div className="col grow" style={{ gap: 8, marginTop: 10 }}>
          <span className="lbl">Volumen</span>
          <input
            type="range"
            min={-36}
            max={6}
            step={0.1}
            value={project.masterVolume}
            onChange={(e) => update((p) => void (p.masterVolume = +e.target.value), { coalesce: 'mvol' })}
            onDoubleClick={() => update((p) => void (p.masterVolume = 0))}
            data-tip="Volumen general (doble clic: 0 dB)"
          />
          <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>{project.masterVolume.toFixed(1)} dB</span>
          <label className="row" style={{ gap: 5, fontSize: 11 }} data-tip="Limitador de picos en el máster (también en la exportación)">
            <input type="checkbox" checked={project.limiter} onChange={(e) => update((p) => void (p.limiter = e.target.checked))} /> Limitador
          </label>
          <span className="dim" style={{ fontSize: 10, lineHeight: 1.5 }}>Barra: pico · zona clara: RMS · línea: pico retenido</span>
        </div>
      </div>
    </div>
  );
}
