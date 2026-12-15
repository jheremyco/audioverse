import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { evalLane, LANE_SPECS, clampLane, sortPoints } from '../engine/automation';
import { evalTrack, projectDuration } from '../engine/evaluate';
import { MOTION_INFO, makeParams } from '../engine/motion';
import { onPeaks, peaksCache } from '../engine/importer';
import type { AutoPoint, CurveType, LaneParam, MotionClip, Project, Track } from '../types';
import { clamp, fmtTime, uid } from '../util';
import { confirmDialog, fitCanvas, Icon, useMedia, useSize } from './common';
import { transport, useRaf } from './transport';

const LANE_H = 86;
const REGION_BAR = 15;
const CLIP_BAND = 18;

export interface ViewState {
  pps: number; // píxeles por segundo
  scrollX: number; // segundo en el borde izquierdo
  trackH: number;
  snap: boolean;
}

const STEPS = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
function rulerStep(pps: number) {
  for (const s of STEPS) if (s * pps >= 90) return s;
  return 600;
}

const CURVES: { id: CurveType; label: string }[] = [
  { id: 'linear', label: 'Lineal' },
  { id: 'smooth', label: 'Suave (S)' },
  { id: 'easeIn', label: 'Aceleración' },
  { id: 'easeOut', label: 'Desaceleración' },
  { id: 'step', label: 'Escalón' },
];

export const LANE_ORDER: LaneParam[] = ['azimuth', 'elevation', 'distance', 'volume', 'pan'];

export function Timeline() {
  const project = useStore((s) => s.project)!;
  const openLanes = useStore((s) => s.openLanes);
  const narrow = useMedia('(max-width: 1000px)');
  const HEADER_W = narrow ? 150 : 232;
  const [view, setView] = useState<ViewState>({ pps: 40, scrollX: 0, trackH: 96, snap: true });
  const [lanesRef, lanesSize] = useSize<HTMLDivElement>();
  const playheadRef = useRef<HTMLDivElement>(null);
  const rulerPlayRef = useRef<HTMLDivElement>(null);
  const [, setPeaksTick] = useState(0);
  const [menu, setMenu] = useState<{ x: number; y: number; trackId: string; lane: LaneParam; pointId: string } | null>(null);
  const duration = projectDuration(project);
  const width = lanesSize.w;
  const visibleSec = width / view.pps;
  const maxScroll = Math.max(0, duration + 5 - visibleSec);

  useEffect(() => onPeaks(() => setPeaksTick((x) => x + 1)) as () => void, []);

  // ajustar a ventana al cargar
  const fitted = useRef(false);
  useEffect(() => {
    if (!fitted.current && width > 0 && duration > 0) {
      fitted.current = true;
      setView((v) => ({ ...v, pps: clamp((width - 20) / duration, 2, 400), scrollX: 0 }));
    }
  }, [width, duration]);

  const zoomAt = useCallback(
    (factor: number, anchorX?: number) => {
      setView((v) => {
        const ax = anchorX ?? (getEngine().getTime() - v.scrollX) * v.pps;
        const tAt = v.scrollX + ax / v.pps;
        const pps = clamp(v.pps * factor, 2, 2000);
        return { ...v, pps, scrollX: Math.max(0, tAt - ax / pps) };
      });
    },
    [],
  );

  // atajos de zoom
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === '+' || e.key === '=') zoomAt(1.25);
      if (e.key === '-') zoomAt(0.8);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [zoomAt]);

  // cursor de reproducción + seguimiento
  useRaf(() => {
    const e = getEngine();
    const t = e.getTime();
    const x = (t - view.scrollX) * view.pps;
    const vis = x >= 0 && x <= width;
    for (const el of [playheadRef.current, rulerPlayRef.current]) {
      if (!el) continue;
      el.style.transform = `translateX(${x}px)`;
      el.style.display = vis ? 'block' : 'none';
    }
    if (e.playing && (x > width - 30 || x < 0) && width > 0) {
      setView((v) => ({ ...v, scrollX: clamp(t - 20 / v.pps, 0, Math.max(0, duration + 5 - width / v.pps)) }));
    }
  }, [view.scrollX, view.pps, width, duration]);

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - rect.left);
    } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = (e.shiftKey ? e.deltaY : e.deltaX) / view.pps;
      setView((v) => ({ ...v, scrollX: clamp(v.scrollX + d, 0, maxScroll) }));
    }
  };

  // ctrl+wheel no debe hacer zoom de la página
  useEffect(() => {
    const el = lanesRef.current;
    if (!el) return;
    const prevent = (e: WheelEvent) => (e.ctrlKey || e.metaKey) && e.preventDefault();
    el.addEventListener('wheel', prevent, { passive: false });
    return () => el.removeEventListener('wheel', prevent);
  }, [lanesRef]);

  const snapT = useCallback(
    (t: number, alt = false) => {
      if (!view.snap || alt) return Math.max(0, t);
      const st = rulerStep(view.pps) / 4;
      return Math.max(0, Math.round(t / st) * st);
    },
    [view.snap, view.pps],
  );

  return (
    <div className="tl" data-testid="timeline">
      <div className="tl-toolbar">
        <button className="iconbtn" onClick={() => zoomAt(0.8)} data-tip="Alejar (tecla -, Ctrl+rueda)" aria-label="Alejar">
          <Icon.zoomout />
        </button>
        <button className="iconbtn" onClick={() => zoomAt(1.25)} data-tip="Acercar (tecla +, Ctrl+rueda)" aria-label="Acercar">
          <Icon.zoomin />
        </button>
        <button className="btn sm" onClick={() => setView((v) => ({ ...v, pps: clamp((width - 20) / Math.max(1, duration), 2, 400), scrollX: 0 }))} data-tip="Ajustar todo el proyecto a la ventana">
          Ajustar
        </button>
        <span className="dim">|</span>
        <span className="muted" data-tip="Zoom vertical: altura de las pistas">Altura</span>
        <input type="range" min={56} max={200} value={view.trackH} style={{ width: 90 }} onChange={(e) => setView((v) => ({ ...v, trackH: +e.target.value }))} />
        <label className="row" style={{ gap: 5 }} data-tip="Ajustar a la cuadrícula al mover regiones, clips y puntos (mantén Alt para desactivar temporalmente)">
          <input type="checkbox" checked={view.snap} onChange={(e) => setView((v) => ({ ...v, snap: e.target.checked }))} /> Ajuste a cuadrícula
        </label>
        <div className="grow" />
        <span className="dim hint" style={{ fontSize: 11 }}>
          Arrastra la barra de la región para moverla · Banda inferior: clips de movimiento
        </span>
      </div>
      <div className="tl-main" style={{ flexDirection: 'column' }}>
        <div className="row" style={{ gap: 0 }}>
          <div className="ruler-spacer" style={{ width: HEADER_W }}>
            {project.selection ? (
              <span data-tip="Región seleccionada (doble clic en la regla para quitarla)">
                Sel: {fmtTime(project.selection.start)} → {fmtTime(project.selection.end)}
              </span>
            ) : (
              <span>Regla de tiempo</span>
            )}
          </div>
          <div className="grow" style={{ position: 'relative' }}>
            <Ruler view={view} width={width} project={project} snapT={snapT} />
            <div ref={rulerPlayRef} className="playhead" style={{ left: 0 }} />
          </div>
        </div>
        <div className="tl-scrollv" onWheel={onWheel}>
          <div className="tl-headers" style={{ width: HEADER_W }}>
            {project.tracks.map((t, i) => (
              <TrackHeaderBlock key={t.id} track={t} index={i} height={view.trackH} lane={openLanes[t.id] ?? null} compact={narrow} />
            ))}
            {project.tracks.length === 0 && <div className="dim" style={{ padding: 16 }}>Sin pistas. Usa «Importar pistas».</div>}
          </div>
          <div className="tl-lanes" ref={lanesRef}>
            {width > 0 &&
              project.tracks.map((t) => (
                <div key={t.id}>
                  <TrackCanvas track={t} project={project} view={view} width={width} snapT={snapT} />
                  {openLanes[t.id] && <LaneCanvas track={t} project={project} lane={openLanes[t.id]!} view={view} width={width} snapT={snapT} onMenu={setMenu} />}
                </div>
              ))}
            <div ref={playheadRef} className="playhead" style={{ left: 0 }} />
          </div>
        </div>
        <div className="row" style={{ gap: 0 }}>
          <div style={{ width: HEADER_W, height: 12, borderTop: '1px solid var(--line)' }} />
          <HScroll view={view} setView={setView} width={width} total={duration + 5} />
        </div>
      </div>
      {menu && <PointMenu menu={menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ── Regla ───────────────────────────────────────────────────
function Ruler({ view, width, project, snapT }: { view: ViewState; width: number; project: Project; snapT: (t: number, alt?: boolean) => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const update = useStore((s) => s.update);
  useEffect(() => {
    const c = ref.current;
    if (!c || width <= 0) return;
    const g = fitCanvas(c, width, 28);
    g.clearRect(0, 0, width, 28);
    const step = rulerStep(view.pps);
    const t0 = Math.floor(view.scrollX / step) * step;
    g.font = '10px ui-monospace, monospace';
    for (let t = t0; t < view.scrollX + width / view.pps + step; t += step) {
      const x = Math.round((t - view.scrollX) * view.pps) + 0.5;
      g.strokeStyle = '#3a3f55';
      g.beginPath();
      g.moveTo(x, 14);
      g.lineTo(x, 28);
      g.stroke();
      g.fillStyle = '#8b90a6';
      g.fillText(fmtTime(t, step < 1), x + 3, 12);
      for (let k = 1; k < 4; k++) {
        const xx = Math.round((t + (k * step) / 4 - view.scrollX) * view.pps) + 0.5;
        g.strokeStyle = '#262a38';
        g.beginPath();
        g.moveTo(xx, 22);
        g.lineTo(xx, 28);
        g.stroke();
      }
    }
    const sel = project.selection;
    if (sel) {
      const a = (sel.start - view.scrollX) * view.pps;
      const b = (sel.end - view.scrollX) * view.pps;
      g.fillStyle = 'rgba(34,211,238,0.25)';
      g.fillRect(a, 0, b - a, 28);
      g.fillStyle = '#22d3ee';
      g.fillRect(a, 0, 1, 28);
      g.fillRect(b, 0, 1, 28);
    }
  }, [view, width, project.selection]);

  const onDown = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const toT = (cx: number) => snapT(view.scrollX + (cx - rect.left) / view.pps, e.altKey);
    const start = toT(e.clientX);
    let moved = false;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const t = toT(ev.clientX);
      if (Math.abs(t - start) * view.pps > 3) {
        moved = true;
        update((p) => void (p.selection = { start: Math.min(start, t), end: Math.max(start, t) }), { history: false });
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) transport.seek(start);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <canvas
      ref={ref}
      className="ruler"
      style={{ display: 'block', width }}
      onPointerDown={onDown}
      onDoubleClick={() => update((p) => void (p.selection = null), { history: false })}
      data-tip="Clic: mover el cursor · Arrastrar: seleccionar región de tiempo · Doble clic: quitar selección"
    />
  );
}

// ── Scroll horizontal ───────────────────────────────────────
function HScroll({ view, setView, width, total }: { view: ViewState; setView: React.Dispatch<React.SetStateAction<ViewState>>; width: number; total: number }) {
  const vis = width / view.pps;
  const frac = Math.min(1, vis / Math.max(total, 0.001));
  const thumbW = Math.max(30, frac * width);
  const maxScroll = Math.max(0, total - vis);
  const left = maxScroll > 0 ? (view.scrollX / maxScroll) * (width - thumbW) : 0;
  const onDown = (e: React.PointerEvent) => {
    const x0 = e.clientX;
    const s0 = view.scrollX;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const ds = width - thumbW > 0 ? (dx / (width - thumbW)) * maxScroll : 0;
      setView((v) => ({ ...v, scrollX: clamp(s0 + ds, 0, maxScroll) }));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="hscroll grow">
      <div className="thumb" style={{ left, width: thumbW }} onPointerDown={onDown} />
    </div>
  );
}

// ── Cabecera de pista ───────────────────────────────────────
let dragTrackId: string | null = null;

function TrackHeaderBlock({ track, index, height, lane, compact }: { track: Track; index: number; height: number; lane: LaneParam | null; compact: boolean }) {
  const update = useStore((s) => s.update);
  const selected = useStore((s) => s.selectedTrackId === track.id);
  const select = useStore((s) => s.select);
  const setOpenLane = useStore((s) => s.setOpenLane);
  const meterRef = useRef<HTMLDivElement>(null);
  const [dropHint, setDropHint] = useState(false);
  const set = (fn: (t: Track) => void, coalesce?: string) =>
    update(
      (p) => {
        const t = p.tracks.find((x) => x.id === track.id);
        if (t) fn(t);
      },
      { coalesce },
    );

  useRaf(() => {
    const lv = getEngine().getLevels?.().tracks[track.id] ?? 0;
    if (meterRef.current) meterRef.current.style.width = `${Math.min(100, Math.max(0, (20 * Math.log10(lv + 1e-6) + 60) / 60) * 100)}%`;
  }, [track.id]);

  const remove = async () => {
    if (await confirmDialog('Eliminar pista', `¿Eliminar la pista «${track.name}» con sus automatizaciones y movimientos? Puedes deshacerlo con Ctrl+Z.`, { danger: true, ok: 'Eliminar' })) {
      update((p) => void (p.tracks = p.tracks.filter((t) => t.id !== track.id)));
    }
  };

  return (
    <>
      <div
        className={`trackhead ${selected ? 'sel' : ''} ${dropHint ? 'dropbefore' : ''} ${track.active ? '' : 'inactive'}`}
        style={{ height }}
        onClick={() => select({ selectedTrackId: track.id })}
        draggable
        onDragStart={(e) => {
          dragTrackId = track.id;
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (dragTrackId && dragTrackId !== track.id) {
            e.preventDefault();
            setDropHint(true);
          }
        }}
        onDragLeave={() => setDropHint(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropHint(false);
          const from = dragTrackId;
          dragTrackId = null;
          if (!from || from === track.id) return;
          update((p) => {
            const i = p.tracks.findIndex((t) => t.id === from);
            const [m] = p.tracks.splice(i, 1);
            const j = p.tracks.findIndex((t) => t.id === track.id);
            p.tracks.splice(j, 0, m);
          });
        }}
        data-testid={`trackhead-${index}`}
      >
        <div className="colorbar" style={{ background: track.color }} />
        <div className="row" style={{ gap: 4 }}>
          <span className="grip" data-tip="Arrastra para reordenar">⋮⋮</span>
          <input type="color" className="swatch" style={{ width: 16, height: 16 }} value={track.color} onChange={(e) => set((t) => void (t.color = e.target.value), 'color' + track.id)} data-tip="Color de la pista" onClick={(e) => (e.stopPropagation(), select({ selectedTrackId: track.id }))} />
          <input className="tname grow" value={track.name} onChange={(e) => set((t) => void (t.name = e.target.value), 'name' + track.id)} onKeyDown={(e) => e.stopPropagation()} aria-label="Nombre de la pista" />
          <button className="iconbtn" style={{ width: 22, height: 22 }} onClick={(e) => (e.stopPropagation(), remove())} data-tip="Eliminar pista" aria-label="Eliminar pista">
            <Icon.trash />
          </button>
        </div>
        <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          <button className={`toggle m ${track.mute ? 'on' : ''}`} onClick={(e) => (e.stopPropagation(), set((t) => void (t.mute = !t.mute)))} data-tip="Mute: silenciar pista (M)">
            M
          </button>
          <button className={`toggle s ${track.solo ? 'on' : ''}`} onClick={(e) => (e.stopPropagation(), set((t) => void (t.solo = !t.solo)))} data-tip="Solo: escuchar solo esta pista (S)">
            S
          </button>
          <button className={`toggle p ${track.active ? 'on' : ''}`} onClick={(e) => (e.stopPropagation(), set((t) => void (t.active = !t.active)))} data-tip="Activar/desactivar pista: desactivada no se reproduce ni se exporta">
            ⏻
          </button>
          <button className={`toggle a ${track.spatial.enabled ? 'on' : ''}`} onClick={(e) => (e.stopPropagation(), set((t) => void (t.spatial.enabled = !t.spatial.enabled)))} data-tip="Espacialización 3D/binaural de esta pista. Desactivada: solo paneo estéreo (útil para bajo o batería estables)">
            3D
          </button>
          <select
            className="toggle"
            style={{ height: 22, color: lane ? '#ddd6fe' : undefined, borderColor: lane ? 'var(--violet)' : undefined }}
            value={lane ?? ''}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setOpenLane(track.id, (e.target.value || null) as LaneParam | null)}
            data-tip="Mostrar carril de automatización (keyframes)"
          >
            <option value="">Autom. ▾</option>
            {LANE_ORDER.map((l) => (
              <option key={l} value={l}>
                {LANE_SPECS[l].label}
                {track.lanes[l].points.length ? ` (${track.lanes[l].points.length})` : ''}
              </option>
            ))}
          </select>
        </div>
        {height >= 88 && !compact && (
          <div className="grid2" style={{ gap: 8 }} onClick={(e) => e.stopPropagation()}>
            <label className="mini" data-tip="Volumen del fader (doble clic: 0 dB)">
              <span>Vol</span>
              <input type="range" min={-60} max={12} step={0.1} value={track.volume} onChange={(e) => set((t) => void (t.volume = +e.target.value), 'vol' + track.id)} onDoubleClick={() => set((t) => void (t.volume = 0))} />
              <span>{track.volume <= -60 ? '-∞' : track.volume.toFixed(1)}</span>
            </label>
            <label className="mini" data-tip="Paneo (doble clic: centro). En modos 3D/binaural desplaza el azimut ±90°">
              <span>Pan</span>
              <input type="range" min={-1} max={1} step={0.01} value={track.pan} onChange={(e) => set((t) => void (t.pan = +e.target.value), 'pan' + track.id)} onDoubleClick={() => set((t) => void (t.pan = 0))} />
              <span>{track.pan === 0 ? 'C' : (track.pan < 0 ? 'L' : 'R') + Math.round(Math.abs(track.pan) * 100)}</span>
            </label>
          </div>
        )}
        <div style={{ height: 3, background: '#07080c', borderRadius: 2, overflow: 'hidden' }}>
          <div ref={meterRef} style={{ height: '100%', width: 0, background: 'linear-gradient(90deg,#22d3ee,#8b5cf6,#f43f5e)' }} />
        </div>
      </div>
      {lane && (
        <div className="lanehead" style={{ height: LANE_H }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b style={{ color: track.color }}>{LANE_SPECS[lane].label}</b>
            <button className="iconbtn" style={{ width: 20, height: 20 }} onClick={() => setOpenLane(track.id, null)} aria-label="Cerrar carril">
              <Icon.x />
            </button>
          </div>
          <span className="dim" style={{ lineHeight: 1.35 }}>{LANE_SPECS[lane].help}</span>
          <span className="dim">{track.lanes[lane].points.length} puntos</span>
        </div>
      )}
    </>
  );
}

// ── Canvas de pista: región, forma de onda, clips de movimiento ─────────
function TrackCanvas({ track, project, view, width, snapT }: { track: Track; project: Project; view: ViewState; width: number; snapT: (t: number, alt?: boolean) => number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const update = useStore((s) => s.update);
  const select = useStore((s) => s.select);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const selected = useStore((s) => s.selectedTrackId === track.id);
  const H = view.trackH;
  const peaks = peaksCache.get(track.fileId);

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = fitCanvas(c, width, H);
    g.clearRect(0, 0, width, H);
    g.fillStyle = selected ? '#0f1119' : '#0b0c12';
    g.fillRect(0, 0, width, H);
    // cuadrícula
    const step = rulerStep(view.pps);
    g.strokeStyle = '#161925';
    for (let t = Math.floor(view.scrollX / step) * step; t < view.scrollX + width / view.pps; t += step) {
      const x = Math.round((t - view.scrollX) * view.pps) + 0.5;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    // región de audio
    const x0 = (track.offset - view.scrollX) * view.pps;
    const x1 = (track.offset + track.duration - view.scrollX) * view.pps;
    const top = 2;
    const bottom = H - CLIP_BAND - 2;
    const rx0 = Math.max(-2, x0);
    const rx1 = Math.min(width + 2, x1);
    if (rx1 > rx0) {
      g.globalAlpha = track.active ? 1 : 0.4;
      g.fillStyle = hexA(track.color, 0.14);
      roundRect(g, x0, top, x1 - x0, bottom - top, 6);
      g.fill();
      g.strokeStyle = hexA(track.color, 0.6);
      g.stroke();
      g.fillStyle = hexA(track.color, 0.5);
      g.fillRect(rx0, top, rx1 - rx0, REGION_BAR);
      g.fillStyle = '#fff';
      g.font = '600 10px system-ui';
      g.save();
      g.beginPath();
      g.rect(rx0, top, rx1 - rx0, REGION_BAR);
      g.clip();
      g.fillText(`${track.name}  ·  ${track.fileName}${track.offset ? `  ·  inicio ${fmtTime(track.offset)}` : ''}`, Math.max(x0, 0) + 6, top + 11);
      g.restore();
      // forma de onda real
      const wTop = top + REGION_BAR + 2;
      const wH = bottom - wTop - 2;
      const mid = wTop + wH / 2;
      if (peaks) {
        const spp = peaks.samplesPerPeak;
        const sr = peaks.sampleRate;
        g.fillStyle = hexA(track.color, track.mute ? 0.35 : 0.9);
        const startPx = Math.max(0, Math.floor(rx0));
        const endPx = Math.min(width, Math.ceil(rx1));
        for (let px = startPx; px < endPx; px++) {
          const ta = view.scrollX + px / view.pps - track.offset;
          const tb = ta + 1 / view.pps;
          let i0 = Math.floor((ta * sr) / spp);
          let i1 = Math.ceil((tb * sr) / spp);
          i0 = Math.max(0, i0);
          i1 = Math.min(peaks.min.length, Math.max(i1, i0 + 1));
          let lo = 0;
          let hi = 0;
          for (let i = i0; i < i1; i++) {
            if (peaks.min[i] < lo) lo = peaks.min[i];
            if (peaks.max[i] > hi) hi = peaks.max[i];
          }
          const y0 = mid - hi * (wH / 2);
          const y1 = mid - lo * (wH / 2);
          g.fillRect(px, y0, 1, Math.max(1, y1 - y0));
        }
      } else {
        g.fillStyle = '#5b6077';
        g.fillText('Calculando forma de onda…', Math.max(x0, 0) + 8, mid);
      }
      // marcas de keyframes de posición (rombos sobre la barra de la región)
      const kts = new Set<number>();
      for (const l of ['azimuth', 'elevation', 'distance'] as const) for (const pt of track.lanes[l].points) kts.add(Math.round(pt.t * 1000) / 1000);
      g.fillStyle = '#fff';
      for (const kt of kts) {
        const kx = (kt - view.scrollX) * view.pps;
        if (kx < -5 || kx > width + 5) continue;
        g.beginPath();
        g.moveTo(kx, top + 2);
        g.lineTo(kx + 4.5, top + 7.5);
        g.lineTo(kx, top + 13);
        g.lineTo(kx - 4.5, top + 7.5);
        g.closePath();
        g.fill();
      }
      g.globalAlpha = 1;
    }
    // banda de clips de movimiento
    const by = H - CLIP_BAND;
    g.fillStyle = '#08090d';
    g.fillRect(0, by, width, CLIP_BAND);
    g.strokeStyle = '#1d2030';
    g.beginPath();
    g.moveTo(0, by + 0.5);
    g.lineTo(width, by + 0.5);
    g.stroke();
    for (const c2 of track.motions) {
      const a = (c2.start - view.scrollX) * view.pps;
      const b = (c2.start + c2.duration - view.scrollX) * view.pps;
      if (b < 0 || a > width) continue;
      const isSel = c2.id === selectedClipId;
      const allowed = project.style === '16D' || MOTION_INFO[c2.type].style8D;
      g.fillStyle = !c2.enabled || !allowed ? '#272a36' : isSel ? '#8b5cf6' : hexA(track.color, 0.55);
      roundRect(g, a, by + 2, Math.max(4, b - a), CLIP_BAND - 4, 4);
      g.fill();
      if (isSel) {
        g.strokeStyle = '#fff';
        g.stroke();
      }
      g.fillStyle = '#fff';
      g.font = '600 10px system-ui';
      g.save();
      g.beginPath();
      g.rect(a, by, b - a, CLIP_BAND);
      g.clip();
      g.fillText(`${MOTION_INFO[c2.type].label}${!allowed ? ' (solo 16D)' : ''}`, Math.max(a, 0) + 5, by + 12.5);
      g.restore();
    }
    // selección de tiempo
    const sel = project.selection;
    if (sel) {
      const a = (sel.start - view.scrollX) * view.pps;
      const b = (sel.end - view.scrollX) * view.pps;
      g.fillStyle = 'rgba(34,211,238,0.08)';
      g.fillRect(a, 0, b - a, H);
    }
  }, [track, view, width, H, peaks, selectedClipId, selected, project.selection, project.style]);

  const hitClip = (x: number): { clip: MotionClip; edge: 'l' | 'r' | null } | null => {
    for (let i = track.motions.length - 1; i >= 0; i--) {
      const c2 = track.motions[i];
      const a = (c2.start - view.scrollX) * view.pps;
      const b = (c2.start + c2.duration - view.scrollX) * view.pps;
      if (x >= a - 4 && x <= b + 4) return { clip: c2, edge: x - a < 6 ? 'l' : b - x < 6 ? 'r' : null };
    }
    return null;
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const t = view.scrollX + x / view.pps;
    const x0 = (track.offset - view.scrollX) * view.pps;
    const x1 = (track.offset + track.duration - view.scrollX) * view.pps;
    select({ selectedTrackId: track.id });
    const drag = (onMove: (dt: number, ev: PointerEvent) => void, onUp?: (moved: boolean) => void) => {
      const sx = e.clientX;
      let moved = false;
      const move = (ev: PointerEvent) => {
        if (Math.abs(ev.clientX - sx) > 2) moved = true;
        if (moved) onMove((ev.clientX - sx) / view.pps, ev);
      };
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        onUp?.(moved);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    };
    const setTrack = (fn: (tr: Track) => void, coalesce: string) =>
      update(
        (p) => {
          const tr = p.tracks.find((q) => q.id === track.id);
          if (tr) fn(tr);
        },
        { coalesce },
      );

    // banda de clips
    if (y >= H - CLIP_BAND) {
      const hit = hitClip(x);
      if (!hit) {
        select({ selectedClipId: null });
        return;
      }
      const { clip, edge } = hit;
      select({ selectedClipId: clip.id });
      const s0 = clip.start;
      const d0 = clip.duration;
      const key = 'clip' + clip.id + Date.now();
      drag((dt, ev) =>
        setTrack((tr) => {
          const c2 = tr.motions.find((m) => m.id === clip.id);
          if (!c2) return;
          if (edge === 'l') {
            const ns = clamp(snapT(s0 + dt, ev.altKey), 0, s0 + d0 - 0.1);
            c2.duration = s0 + d0 - ns;
            c2.start = ns;
          } else if (edge === 'r') {
            c2.duration = Math.max(0.1, snapT(s0 + d0 + dt, ev.altKey) - s0);
          } else {
            c2.start = snapT(s0 + dt, ev.altKey);
          }
        }, key),
      );
      return;
    }
    // barra superior de la región: mover región
    if (y <= REGION_BAR + 2 && x >= x0 && x <= x1) {
      const o0 = track.offset;
      const key = 'off' + track.id + Date.now();
      drag((dt, ev) => setTrack((tr) => void (tr.offset = snapT(o0 + dt, ev.altKey)), key));
      return;
    }
    // Mayús + arrastrar: selección de región de tiempo
    if (e.shiftKey) {
      const st = snapT(t, e.altKey);
      drag((dt, ev) => {
        const en = snapT(t + dt, ev.altKey);
        update((p) => void (p.selection = { start: Math.min(st, en), end: Math.max(st, en) }), { history: false });
      });
      return;
    }
    drag(
      () => {},
      (moved) => !moved && transport.seek(snapT(t, e.altKey)),
    );
  };

  const onDouble = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (y < H - CLIP_BAND || hitClip(x)) return;
    const t = snapT(view.scrollX + x / view.pps);
    const id = uid('m');
    const type = 'circular';
    update((p) => {
      const tr = p.tracks.find((q) => q.id === track.id);
      tr?.motions.push({ id, type, start: t, duration: Math.max(2, Math.min(16, track.offset + track.duration - t)), params: makeParams(type), enabled: true });
    });
    select({ selectedClipId: id });
  };

  const onMoveCursor = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const x0 = (track.offset - view.scrollX) * view.pps;
    const x1 = (track.offset + track.duration - view.scrollX) * view.pps;
    let cur = 'text';
    if (y >= H - CLIP_BAND) {
      const hit = hitClip(x);
      cur = hit ? (hit.edge ? 'ew-resize' : 'grab') : 'copy';
    } else if (y <= REGION_BAR + 2 && x >= x0 && x <= x1) cur = 'grab';
    e.currentTarget.style.cursor = cur;
  };

  return <canvas ref={ref} className="lanecanvas trackrow" style={{ height: H }} onPointerDown={onDown} onDoubleClick={onDouble} onPointerMove={onMoveCursor} data-testid={`trackcanvas-${track.id}`} />;
}

// ── Carril de automatización ────────────────────────────────
function LaneCanvas(props: {
  track: Track;
  project: Project;
  lane: LaneParam;
  view: ViewState;
  width: number;
  snapT: (t: number, alt?: boolean) => number;
  onMenu: (m: { x: number; y: number; trackId: string; lane: LaneParam; pointId: string }) => void;
}) {
  const { track, project, lane, view, width, snapT } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const update = useStore((s) => s.update);
  const pointSel = useStore((s) => s.pointSel);
  const select = useStore((s) => s.select);
  const [box, setBox] = useState<{ a: number; b: number; va: number; vb: number } | null>(null);
  const spec = LANE_SPECS[lane];
  const H = LANE_H;
  const pad = 8;
  const points = track.lanes[lane].points;
  const selIds = useMemo(() => new Set(pointSel && pointSel.trackId === track.id && pointSel.lane === lane ? pointSel.ids : []), [pointSel, track.id, lane]);
  const base = lane === 'volume' || lane === 'pan' ? 0 : track.spatial[lane];
  const vToY = (v: number) => pad + (1 - (v - spec.min) / (spec.max - spec.min)) * (H - 2 * pad);
  const yToV = (y: number) => spec.min + (1 - (y - pad) / (H - 2 * pad)) * (spec.max - spec.min);
  const tToX = (t: number) => (t - view.scrollX) * view.pps;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = fitCanvas(c, width, H);
    g.fillStyle = '#090a10';
    g.fillRect(0, 0, width, H);
    // líneas de referencia
    g.font = '9px ui-monospace, monospace';
    const refs = lane === 'azimuth' ? [-180, 0, 180] : lane === 'elevation' ? [-45, 0, 45] : lane === 'distance' ? [1, 2, 5] : lane === 'volume' ? [-48, -24, -12, 0] : [-1, 0, 1];
    for (const r of refs) {
      const y = Math.round(vToY(r)) + 0.5;
      g.strokeStyle = r === 0 ? '#262a3a' : '#171a25';
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(width, y);
      g.stroke();
      g.fillStyle = '#4a5068';
      const label = lane === 'azimuth' ? `${r}°${r === 0 ? ' frente' : ' detrás'}` : `${r}${spec.unit}`;
      g.fillText(label, 4, y - 2);
    }
    // valor efectivo final (incluye clips de movimiento) para azimut/elevación/distancia
    if (lane === 'azimuth' || lane === 'elevation' || lane === 'distance') {
      g.strokeStyle = hexA('#22d3ee', 0.35);
      g.setLineDash([2, 3]);
      g.beginPath();
      let prevAz = NaN;
      for (let px = 0; px <= width; px += 2) {
        const t = view.scrollX + px / view.pps;
        const f = evalTrack(project, track, t);
        let v = lane === 'azimuth' ? f.az : lane === 'elevation' ? f.el : f.dist;
        if (lane === 'azimuth') {
          // envolver en ±180 para visualizar la dirección real
          v = ((((v + 180) % 360) + 360) % 360) - 180;
          if (Math.abs(v - prevAz) > 180) g.moveTo(px, vToY(v));
          prevAz = v;
        }
        if (px === 0) g.moveTo(px, vToY(v));
        else g.lineTo(px, vToY(v));
      }
      g.stroke();
      g.setLineDash([]);
    }
    // curva de automatización
    g.strokeStyle = points.length ? track.color : '#3a3f55';
    g.lineWidth = 2;
    if (!points.length) g.setLineDash([5, 4]);
    g.beginPath();
    for (let px = 0; px <= width; px += 1) {
      const t = view.scrollX + px / view.pps;
      const v = evalLane(points, t, base);
      const y = vToY(clampLane(lane, v));
      if (px === 0) g.moveTo(px, y);
      else g.lineTo(px, y);
    }
    g.stroke();
    g.setLineDash([]);
    g.lineWidth = 1;
    // puntos
    for (const p of points) {
      const x = tToX(p.t);
      if (x < -6 || x > width + 6) continue;
      const y = vToY(p.v);
      const s = selIds.has(p.id);
      g.fillStyle = s ? '#fff' : track.color;
      g.strokeStyle = s ? track.color : '#05060a';
      g.lineWidth = 2;
      g.beginPath();
      if (p.curve === 'step') g.rect(x - 4, y - 4, 8, 8);
      else g.arc(x, y, s ? 5.5 : 4.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.lineWidth = 1;
    }
    if (box) {
      g.fillStyle = 'rgba(139,92,246,0.15)';
      g.strokeStyle = '#8b5cf6';
      const a = tToX(Math.min(box.a, box.b));
      const b = tToX(Math.max(box.a, box.b));
      const ya = vToY(Math.max(box.va, box.vb));
      const yb = vToY(Math.min(box.va, box.vb));
      g.fillRect(a, ya, b - a, yb - ya);
      g.strokeRect(a, ya, b - a, yb - ya);
    }
    if (!points.length) {
      g.fillStyle = '#5b6077';
      g.font = '11px system-ui';
      g.fillText(`Sin keyframes: valor base ${base}${spec.unit}. Haz clic para crear un punto.`, 60, H - 10);
    }
  }, [track, project, lane, view, width, points, selIds, box, base]);

  const hitPoint = (x: number, y: number) => {
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      if (Math.abs(tToX(p.t) - x) <= 7 && Math.abs(vToY(p.v) - y) <= 7) return p;
    }
    return null;
  };

  const setPoints = (fn: (pts: AutoPoint[]) => AutoPoint[], coalesce?: string) =>
    update(
      (p) => {
        const tr = p.tracks.find((q) => q.id === track.id);
        if (tr) tr.lanes[lane].points = sortPoints(fn(tr.lanes[lane].points));
      },
      { coalesce },
    );

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const t = view.scrollX + x / view.pps;
    const v = yToV(y);
    select({ selectedTrackId: track.id });
    let hit = hitPoint(x, y);
    let ids: string[];
    if (e.shiftKey && !hit) {
      // selección por caja
      const b0 = { a: t, b: t, va: v, vb: v };
      setBox(b0);
      const move = (ev: PointerEvent) => setBox({ ...b0, b: view.scrollX + (ev.clientX - rect.left) / view.pps, vb: yToV(ev.clientY - rect.top) });
      const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        const tb = view.scrollX + (ev.clientX - rect.left) / view.pps;
        const vb = yToV(ev.clientY - rect.top);
        const [ta, tz] = [Math.min(t, tb), Math.max(t, tb)];
        const [va, vz] = [Math.min(v, vb), Math.max(v, vb)];
        select({ pointSel: { trackId: track.id, lane, ids: points.filter((p) => p.t >= ta && p.t <= tz && p.v >= va && p.v <= vz).map((p) => p.id) } });
        setBox(null);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    const key = 'pts' + Date.now();
    if (!hit) {
      // crear punto
      const np: AutoPoint = { id: uid('k'), t: snapT(t, e.altKey), v: clampLane(lane, round(v, lane)), curve: lane === 'azimuth' || lane === 'elevation' ? 'smooth' : 'linear' };
      setPoints((pts) => [...pts, np], key);
      hit = np;
      ids = [np.id];
    } else if (e.ctrlKey || e.metaKey) {
      ids = selIds.has(hit.id) ? [...selIds].filter((i) => i !== hit!.id) : [...selIds, hit.id];
    } else {
      ids = selIds.has(hit.id) ? [...selIds] : [hit.id];
    }
    select({ pointSel: { trackId: track.id, lane, ids } });
    // arrastrar puntos seleccionados
    const orig = new Map(points.map((p) => [p.id, { t: p.t, v: p.v }]));
    if (!orig.has(hit.id)) orig.set(hit.id, { t: hit.t, v: hit.v });
    const anchor = orig.get(hit.id)!;
    const sx = e.clientX;
    const sy = e.clientY;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - sx) < 2 && Math.abs(ev.clientY - sy) < 2) return;
      const nt = snapT(anchor.t + (ev.clientX - sx) / view.pps, ev.altKey);
      const dt = nt - anchor.t;
      const dv = yToV(sy - rect.top + (ev.clientY - sy)) - yToV(sy - rect.top);
      setPoints(
        (pts) =>
          pts.map((p) => {
            if (!ids.includes(p.id)) return p;
            const o = orig.get(p.id) ?? { t: p.t, v: p.v };
            return { ...p, t: Math.max(0, o.t + dt), v: clampLane(lane, round(o.v + dv, lane)) };
          }),
        key,
      );
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onDouble = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitPoint(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      setPoints((pts) => pts.filter((p) => p.id !== hit.id));
      select({ pointSel: null });
    }
  };

  const onContext = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitPoint(e.clientX - rect.left, e.clientY - rect.top);
    if (hit) {
      e.preventDefault();
      props.onMenu({ x: e.clientX, y: e.clientY, trackId: track.id, lane, pointId: hit.id });
    }
  };

  const [hover, setHover] = useState<string | null>(null);
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = hitPoint(e.clientX - rect.left, e.clientY - rect.top);
    e.currentTarget.style.cursor = hit ? 'move' : 'crosshair';
    setHover(hit ? `${fmtTime(hit.t)} · ${hit.v.toFixed(lane === 'pan' ? 2 : 1)}${spec.unit} · ${CURVES.find((c) => c.id === hit.curve)?.label}` : null);
  };

  return (
    <div style={{ position: 'relative' }}>
      <canvas
        ref={ref}
        className="lanecanvas trackrow keys"
        style={{ height: H }}
        onPointerDown={onDown}
        onDoubleClick={onDouble}
        onContextMenu={onContext}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        data-testid={`lane-${track.id}-${lane}`}
      />
      {hover && <div style={{ position: 'absolute', right: 8, top: 4, fontSize: 11, color: '#c4b5fd', pointerEvents: 'none', background: '#0b0c12cc', padding: '1px 6px', borderRadius: 4 }}>{hover}</div>}
    </div>
  );
}

function PointMenu({ menu, onClose }: { menu: { x: number; y: number; trackId: string; lane: LaneParam; pointId: string }; onClose: () => void }) {
  const update = useStore((s) => s.update);
  useEffect(() => {
    const f = () => onClose();
    const t = setTimeout(() => window.addEventListener('mousedown', f), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener('mousedown', f);
    };
  }, [onClose]);
  const set = (fn: (p: AutoPoint[]) => AutoPoint[]) =>
    update((p) => {
      const tr = p.tracks.find((q) => q.id === menu.trackId);
      if (tr) tr.lanes[menu.lane].points = fn(tr.lanes[menu.lane].points);
    });
  return (
    <div className="card" style={{ position: 'fixed', left: Math.min(menu.x, window.innerWidth - 190), top: Math.min(menu.y, window.innerHeight - 260), padding: 6, zIndex: 60, minWidth: 170 }} onMouseDown={(e) => e.stopPropagation()}>
      <div className="dim" style={{ padding: '4px 8px', fontSize: 11 }}>Curva hasta el siguiente punto</div>
      {CURVES.map((c) => (
        <button
          key={c.id}
          className="btn ghost sm"
          style={{ width: '100%', justifyContent: 'flex-start' }}
          onClick={() => {
            set((pts) => pts.map((p) => (p.id === menu.pointId ? { ...p, curve: c.id } : p)));
            onClose();
          }}
        >
          {c.label}
        </button>
      ))}
      <button
        className="btn ghost sm"
        style={{ width: '100%', justifyContent: 'flex-start', color: '#fda4af' }}
        onClick={() => {
          set((pts) => pts.filter((p) => p.id !== menu.pointId));
          onClose();
        }}
      >
        Eliminar punto
      </button>
    </div>
  );
}

function round(v: number, lane: LaneParam) {
  if (lane === 'pan') return Math.round(v * 100) / 100;
  if (lane === 'distance') return Math.round(v * 100) / 100;
  return Math.round(v * 10) / 10;
}

export function hexA(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
