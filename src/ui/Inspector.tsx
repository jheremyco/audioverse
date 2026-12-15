import { useEffect, useRef, useState } from 'react';
import { selectedTrack, useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { MOTION_INFO, PARAM_SPECS, makeParams, evalMotion } from '../engine/motion';
import { evalLane, LANE_SPECS, sortPoints } from '../engine/automation';
import { defaultEffects } from '../state/defaults';
import { db } from '../storage/db';
import type { AutoPoint, MotionClip, MotionType, Project, RenderMode, Track } from '../types';
import { clamp, fmtTime, uid } from '../util';
import { fitCanvas, Help, Icon, Param, Switch, confirmDialog } from './common';
import { TemplatesSection } from './Templates';
import { TrajectoryPanel } from './Trajectory';

type Tab = 'track' | 'traj' | 'motion' | 'fx' | 'project';

export function Inspector({ className = '' }: { className?: string }) {
  const [tab, setTab] = useState<Tab>('track');
  const track = useStore(selectedTrack);
  const selectedClipId = useStore((s) => s.selectedClipId);
  const project = useStore((s) => s.project);
  useEffect(() => {
    if (selectedClipId) setTab('motion');
  }, [selectedClipId]);
  return (
    <aside className={`inspector ${className}`} data-testid="inspector">
      <div className="insp-tabs">
        {(
          [
            ['track', 'Pista'],
            ['traj', 'Trayectoria'],
            ['motion', 'Movimiento'],
            ['fx', 'Efectos'],
            ['project', 'Proyecto'],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} data-testid={`tab-${k}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="insp-body">
        {tab === 'project' ? (
          <ProjectPanel />
        ) : !track ? (
          <div className="empty">Selecciona una pista en el editor para ver sus controles.</div>
        ) : tab === 'track' ? (
          <TrackPanel track={track} />
        ) : tab === 'traj' && project ? (
          <TrajectoryPanel track={track} project={project} />
        ) : tab === 'motion' ? (
          <MotionPanel track={track} />
        ) : (
          <FxPanel track={track} />
        )}
      </div>
    </aside>
  );
}

function useTrackSetter(track: Track) {
  const update = useStore((s) => s.update);
  return (fn: (t: Track) => void, coalesce?: string) =>
    update(
      (p) => {
        const t = p.tracks.find((x) => x.id === track.id);
        if (t) fn(t);
      },
      { coalesce: coalesce ? coalesce + track.id : undefined },
    );
}

// ── Pista ───────────────────────────────────────────────────
function TrackPanel({ track }: { track: Track }) {
  const set = useTrackSetter(track);
  const project = useStore((s) => s.project)!;
  const sp = track.spatial;
  const spatialActive = sp.enabled && project.renderMode !== 'stereo';
  return (
    <>
      <div className="row">
        <span style={{ width: 10, height: 10, borderRadius: 3, background: track.color }} />
        <b className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{track.name}</b>
        <span className="tag">{fmtTime(track.duration, false)}</span>
      </div>
      <div className="insp-section">
        <header>Mezcla</header>
        <div className="body">
          <Param label="Volumen" value={track.volume} min={-60} max={12} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.volume = v), 'vol')} tip="Fader de la pista (doble clic: 0 dB)" />
          <Param label="Paneo" value={track.pan} min={-1} max={1} def={0} onChange={(v) => set((t) => void (t.pan = v), 'pan')} tip="Estéreo: paneo L/R. Modos 3D: desplaza el azimut ±90°." />
          <Param label="Inicio" value={track.offset} min={0} max={600} step={0.001} unit=" s" digits={3} def={0} onChange={(v) => set((t) => void (t.offset = v), 'off')} tip="Posición de la región en la línea de tiempo (también arrastrando su barra superior)" />
          <div className="row" style={{ gap: 6 }}>
            <button className={`toggle m ${track.mute ? 'on' : ''}`} onClick={() => set((t) => void (t.mute = !t.mute))}>Mute</button>
            <button className={`toggle s ${track.solo ? 'on' : ''}`} onClick={() => set((t) => void (t.solo = !t.solo))}>Solo</button>
            <button className={`toggle p ${track.active ? 'on' : ''}`} onClick={() => set((t) => void (t.active = !t.active))}>{track.active ? 'Activa' : 'Desactivada'}</button>
          </div>
        </div>
      </div>
      <div className={`insp-section ${sp.enabled ? '' : 'off'}`}>
        <header>
          <span>
            Posición espacial <Help text="Posición base de la fuente cuando no hay keyframes. Los clips de movimiento se suman a esta posición. Arrastra el punto en la vista superior." />
          </span>
          <Switch on={sp.enabled} onChange={(v) => set((t) => void (t.spatial.enabled = v))} tip="Activar espacialización para esta pista" />
        </header>
        <div className="body">
          {!spatialActive && (
            <div className="notice warn">
              {project.renderMode === 'stereo'
                ? 'Modo estéreo convencional: solo se aplica la componente izquierda-derecha del movimiento (sin delante/detrás ni elevación).'
                : 'Espacialización desactivada en esta pista: se mezcla en estéreo con su paneo.'}
            </div>
          )}
          <PositionPad track={track} onChange={(az, dist) => set((t) => ((t.spatial.azimuth = az), (t.spatial.distance = dist)), 'pad')} />
          <Param label="Azimut" value={sp.azimuth} min={-180} max={180} step={1} unit="°" digits={0} def={0} onChange={(v) => set((t) => void (t.spatial.azimuth = v), 'az')} tip="0° frente · 90° derecha · ±180° detrás · -90° izquierda" />
          <Param label="Elevación" value={sp.elevation} min={-90} max={90} step={1} unit="°" digits={0} def={0} onChange={(v) => set((t) => void (t.spatial.elevation = v), 'el')} tip={project.style === '8D' ? 'En modo 8D la elevación se ignora (plano horizontal).' : 'Altura de la fuente'} />
          <Param label="Distancia" value={sp.distance} min={0.3} max={10} step={0.01} unit=" m" def={1.5} onChange={(v) => set((t) => void (t.spatial.distance = v), 'dist')} tip="Distancia percibida" />
          <Param label="Intensidad" value={sp.intensity} min={0} max={1} def={1} onChange={(v) => set((t) => void (t.spatial.intensity = v), 'int')} tip="Control de intensidad espacial: escala los ángulos (0 = todo al frente, 1 = movimiento completo)" />
          <label className="row" data-tip="Atenuación con la distancia (modelo inverso) + filtro de absorción del aire">
            <input type="checkbox" checked={sp.distanceCues} onChange={(e) => set((t) => void (t.spatial.distanceCues = e.target.checked))} /> Percepción de distancia
          </label>
        </div>
      </div>
      <div className="insp-section">
        <header>Automatizaciones</header>
        <div className="body">
          {(['azimuth', 'elevation', 'distance', 'volume', 'pan'] as const).map((l) => (
            <div key={l} className="row" style={{ justifyContent: 'space-between' }}>
              <span className="muted">{LANE_SPECS[l].label}</span>
              <span className="row" style={{ gap: 6 }}>
                <span className="tag">{track.lanes[l].points.length} pts</span>
                <button className="btn sm" onClick={() => useStore.getState().setOpenLane(track.id, l)}>Editar</button>
                {track.lanes[l].points.length > 0 && (
                  <button className="iconbtn" style={{ width: 26, height: 26 }} data-tip="Borrar todos los puntos" onClick={() => set((t) => void (t.lanes[l].points = []))}>
                    <Icon.trash />
                  </button>
                )}
              </span>
            </div>
          ))}
          <span className="dim" style={{ fontSize: 11, lineHeight: 1.5 }}>
            Clic en el carril: crear punto · arrastrar: mover · doble clic: borrar · clic derecho: tipo de curva · Mayús+arrastrar: seleccionar varios · Ctrl+C / Ctrl+V: copiar y pegar en el cursor.
          </span>
        </div>
      </div>
    </>
  );
}

/** Vista superior para arrastrar la posición base de la fuente (azimut + distancia). */
function PositionPad({ track, onChange }: { track: Track; onChange: (az: number, dist: number) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const size = 180;
  const maxD = 5;
  useEffect(() => {
    const g = fitCanvas(ref.current!, size, size);
    const c = size / 2;
    const k = (size / 2 - 12) / maxD;
    g.fillStyle = '#07080c';
    g.fillRect(0, 0, size, size);
    g.strokeStyle = '#1e2232';
    for (const r of [1, 2, 3, 4, 5]) {
      g.beginPath();
      g.arc(c, c, r * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#4a5068';
    g.font = '9px system-ui';
    g.fillText('FRENTE', c - 16, 10);
    g.fillText('DETRÁS', c - 16, size - 3);
    g.fillText('IZQ', 2, c + 3);
    g.fillText('DER', size - 20, c + 3);
    g.fillStyle = '#2a2e40';
    g.beginPath();
    g.arc(c, c, 8, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c4b5fd';
    g.beginPath();
    g.moveTo(c, c - 12);
    g.lineTo(c - 3, c - 7);
    g.lineTo(c + 3, c - 7);
    g.fill();
    const a = (track.spatial.azimuth * Math.PI) / 180;
    const d = Math.min(maxD, track.spatial.distance);
    const x = c + Math.sin(a) * d * k;
    const y = c - Math.cos(a) * d * k;
    g.fillStyle = track.color;
    g.shadowColor = track.color;
    g.shadowBlur = 12;
    g.beginPath();
    g.arc(x, y, 7, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
  }, [track]);
  const handle = (e: React.PointerEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const k = (size / 2 - 12) / maxD;
    const dx = (e.clientX - rect.left - size / 2) / k;
    const dy = -(e.clientY - rect.top - size / 2) / k;
    const az = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    const dist = clamp(Math.round(Math.hypot(dx, dy) * 100) / 100, 0.3, 10);
    onChange(az, dist);
  };
  return (
    <canvas
      ref={ref}
      style={{ alignSelf: 'center', borderRadius: 10, border: '1px solid var(--line)', cursor: 'crosshair', touchAction: 'none' }}
      onPointerDown={(e) => {
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
        handle(e);
      }}
      onPointerMove={(e) => e.buttons && handle(e)}
      data-tip="Arrastra para colocar la fuente alrededor del oyente (vista superior)"
    />
  );
}

// ── Movimiento ──────────────────────────────────────────────
const TYPES = Object.keys(MOTION_INFO) as MotionType[];

function MotionPanel({ track }: { track: Track }) {
  const set = useTrackSetter(track);
  const project = useStore((s) => s.project)!;
  const selectedClipId = useStore((s) => s.selectedClipId);
  const select = useStore((s) => s.select);
  const toast = useStore((s) => s.toast);
  const clip = track.motions.find((c) => c.id === selectedClipId) ?? null;
  const [copyTargets, setCopyTargets] = useState<string[]>([]);

  const add = (type: MotionType) => {
    const now = getEngine().getTime();
    const sel = project.selection;
    const start = sel ? sel.start : Math.max(track.offset, Math.min(now, track.offset + track.duration - 1));
    const end = sel ? sel.end : Math.min(track.offset + track.duration, start + 16);
    const c: MotionClip = { id: uid('m'), type, start, duration: Math.max(0.5, end - start), params: makeParams(type), enabled: true };
    set((t) => void t.motions.push(c));
    select({ selectedClipId: c.id });
  };

  const setClip = (fn: (c: MotionClip) => void, coalesce?: string) =>
    set((t) => {
      const c = t.motions.find((m) => m.id === selectedClipId);
      if (c) fn(c);
    }, coalesce);

  const bake = () => {
    if (!clip) return;
    // convierte el clip en keyframes editables (trayectoria personalizada)
    const maxRate = ['circular', 'orbital', 'envelop', 'oscillation', 'random'].includes(clip.type) ? clip.params.speed : clip.params.repeat / clip.duration;
    const dt = clamp(1 / Math.max(0.01, maxRate * 12), 0.05, 0.5);
    set((t) => {
      const L = t.lanes;
      const base = (lane: 'azimuth' | 'elevation' | 'distance') => (tt: number) => evalLane(L[lane].points, tt, t.spatial[lane]);
      const bAz = base('azimuth');
      const bEl = base('elevation');
      const bD = base('distance');
      const az: AutoPoint[] = [];
      const el: AutoPoint[] = [];
      const ds: AutoPoint[] = [];
      let prevAz: number | null = null;
      const n = Math.ceil(clip.duration / dt);
      for (let i = 0; i <= n; i++) {
        const tt = clip.start + Math.min(clip.duration, i * dt);
        const o = evalMotion({ ...clip, enabled: true }, tt) ?? { az: 0, el: 0, distMul: 1 };
        let a = bAz(tt) + o.az;
        // mantener el azimut dentro de ±360: un salto de exactamente 360° es inaudible
        while (a > 360) a -= 360;
        while (a < -360) a += 360;
        if (prevAz !== null && Math.abs(a - prevAz) > 300) {
          const last = az[az.length - 1];
          last.curve = 'step';
        }
        prevAz = a;
        az.push({ id: uid('k'), t: tt, v: Math.round(a * 10) / 10, curve: 'linear' });
        el.push({ id: uid('k'), t: tt, v: clamp(bEl(tt) + o.el, -90, 90), curve: 'linear' });
        ds.push({ id: uid('k'), t: tt, v: clamp(bD(tt) * o.distMul, 0.3, 10), curve: 'linear' });
      }
      const outside = (pts: AutoPoint[]) => pts.filter((p) => p.t < clip.start || p.t > clip.start + clip.duration);
      L.azimuth.points = sortPoints([...outside(L.azimuth.points), ...az]);
      if (el.some((p) => Math.abs(p.v - el[0].v) > 0.01) || L.elevation.points.length) L.elevation.points = sortPoints([...outside(L.elevation.points), ...el]);
      if (ds.some((p) => Math.abs(p.v - ds[0].v) > 0.001) || L.distance.points.length) L.distance.points = sortPoints([...outside(L.distance.points), ...ds]);
      t.motions = t.motions.filter((m) => m.id !== clip.id);
    });
    select({ selectedClipId: null });
    useStore.getState().setOpenLane(track.id, 'azimuth');
    toast('Movimiento convertido en keyframes de azimut/elevación/distancia. Ahora puedes editarlos punto a punto.', 'success');
  };

  const [presetName, setPresetName] = useState<string | null>(null);
  const savePreset = async () => {
    if (!clip || presetName === null) return;
    const name = presetName.trim() || MOTION_INFO[clip.type].label + ' (mío)';
    setPresetName(null);
    await db.savePreset({
      id: uid('up'),
      name,
      category: 'Mis presets',
      description: `${MOTION_INFO[clip.type].label} personalizado`,
      clips: [{ type: clip.type, params: { ...clip.params } }],
      custom: true,
    });
    toast(`Preset «${name}» guardado en la biblioteca.`, 'success');
  };

  const copyTo = () => {
    if (!clip || !copyTargets.length) return;
    useStore.getState().update((p) => {
      for (const t of p.tracks) if (copyTargets.includes(t.id)) t.motions.push({ ...structuredClone(clip), id: uid('m') });
    });
    toast(`Movimiento copiado a ${copyTargets.length} pista(s).`, 'success');
    setCopyTargets([]);
  };

  return (
    <>
      <div className="insp-section">
        <header>
          <span>
            Añadir movimiento <Help text="Se añade en el cursor (o en la región seleccionada) con 16 s de duración. Ajusta su duración arrastrando los bordes del clip en la banda inferior de la pista." />
          </span>
          <span className="tag">{project.style}</span>
        </header>
        <div className="body">
          <div className="motiongrid">
            {TYPES.map((t) => {
              const ok = project.style === '16D' || MOTION_INFO[t].style8D;
              return (
                <button key={t} disabled={!ok} onClick={() => add(t)} data-tip={ok ? MOTION_INFO[t].description : 'Disponible en modo 16D (requiere elevación o combinaciones)'}>
                  {MOTION_INFO[t].label}
                </button>
              );
            })}
            <button onClick={() => useStore.getState().setOpenLane(track.id, 'azimuth')} data-tip="Movimiento personalizado: dibuja tu propia trayectoria con keyframes de azimut, elevación y distancia">
              ✎ Personalizado
            </button>
          </div>
        </div>
      </div>
      <div className="insp-section">
        <header>Movimientos de la pista ({track.motions.length})</header>
        <div className="body">
          {track.motions.length === 0 && <span className="dim">Ninguno. La fuente permanece en su posición base (o sigue sus keyframes).</span>}
          {[...track.motions]
            .sort((a, b) => a.start - b.start)
            .map((m) => (
              <div key={m.id} className={`motionitem ${m.id === selectedClipId ? 'sel' : ''}`} onClick={() => select({ selectedClipId: m.id })}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <b style={{ fontSize: 12 }}>{MOTION_INFO[m.type].label}</b>
                  <Switch on={m.enabled} onChange={(v) => set((t) => void (t.motions.find((x) => x.id === m.id)!.enabled = v))} tip="Activar/desactivar este movimiento" />
                </div>
                <span className="dim" style={{ fontSize: 11 }}>
                  {fmtTime(m.start)} → {fmtTime(m.start + m.duration)} ({m.duration.toFixed(2)} s)
                </span>
              </div>
            ))}
        </div>
      </div>
      {clip && (
        <div className="insp-section" data-testid="clip-editor">
          <header>
            <span>Editar: {MOTION_INFO[clip.type].label}</span>
            <button
              className="iconbtn"
              style={{ width: 26, height: 26 }}
              data-tip="Eliminar movimiento (Supr)"
              onClick={async () => {
                if (await confirmDialog('Eliminar movimiento', '¿Eliminar este movimiento de la pista?', { danger: true, ok: 'Eliminar' })) {
                  set((t) => void (t.motions = t.motions.filter((m) => m.id !== clip.id)));
                  select({ selectedClipId: null });
                }
              }}
            >
              <Icon.trash />
            </button>
          </header>
          <div className="body">
            <span className="dim" style={{ fontSize: 11, lineHeight: 1.5 }}>{MOTION_INFO[clip.type].description}</span>
            <label className="param">
              <span>Tipo</span>
              <select
                className="input"
                style={{ height: 26, gridColumn: 'span 2' }}
                value={clip.type}
                onChange={(e) => {
                  const ty = e.target.value as MotionType;
                  setClip((c) => ((c.type = ty), (c.params = makeParams(ty, { speed: c.params.speed, smoothness: c.params.smoothness, distance: c.params.distance }))));
                }}
              >
                {TYPES.map((t) => (
                  <option key={t} value={t} disabled={project.style === '8D' && !MOTION_INFO[t].style8D}>
                    {MOTION_INFO[t].label}
                  </option>
                ))}
              </select>
            </label>
            <Param label="Inicio" value={clip.start} min={0} max={Math.max(600, clip.start)} step={0.01} unit=" s" onChange={(v) => setClip((c) => void (c.start = v), 'cs')} />
            <Param label="Duración" value={clip.duration} min={0.1} max={Math.max(600, clip.duration)} step={0.01} unit=" s" onChange={(v) => setClip((c) => void (c.duration = v), 'cd')} tip="Duración del movimiento" />
            {MOTION_INFO[clip.type].params.map((k) => {
              const s = PARAM_SPECS[k];
              if (k === 'direction')
                return (
                  <label key={k} className="param" data-tip={s.help}>
                    <span>{s.label}</span>
                    <div className="seg" style={{ gridColumn: 'span 2' }}>
                      <button className={clip.params.direction === 1 ? 'on' : ''} onClick={() => setClip((c) => void (c.params.direction = 1))}>
                        ↻ Horario
                      </button>
                      <button className={clip.params.direction === -1 ? 'on' : ''} onClick={() => setClip((c) => void (c.params.direction = -1))}>
                        ↺ Antihorario
                      </button>
                    </div>
                  </label>
                );
              return (
                <Param
                  key={k}
                  label={s.label}
                  value={clip.params[k] as number}
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  unit={s.unit ? ' ' + s.unit : ''}
                  digits={s.step >= 1 ? 0 : 2}
                  tip={s.help}
                  log={k === 'speed'}
                  onChange={(v) => setClip((c) => void ((c.params[k] as number) = s.step >= 1 ? Math.round(v) : v), 'p' + k)}
                />
              );
            })}
            {['circular', 'orbital', 'envelop', 'oscillation'].includes(clip.type) && (
              <span className="dim" style={{ fontSize: 11 }}>
                {(1 / clip.params.speed).toFixed(1)} s por ciclo · {(clip.duration * clip.params.speed).toFixed(1)} ciclos en el clip
              </span>
            )}
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <button className="btn sm" onClick={() => set((t) => void t.motions.push({ ...structuredClone(clip), id: uid('m'), start: clip.start + clip.duration }))} data-tip="Duplicar a continuación">
                <Icon.copy /> Duplicar
              </button>
              <button className="btn sm" onClick={bake} data-tip="Convierte este movimiento en keyframes editables punto a punto (trayectoria personalizada)">
                <Icon.edit /> A keyframes
              </button>
              <button className="btn sm" onClick={() => setPresetName(MOTION_INFO[clip.type].label + ' (mío)')} data-tip="Guardar estos parámetros como preset propio en la biblioteca">
                <Icon.save /> Guardar preset
              </button>
            </div>
            {presetName !== null && (
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input grow"
                  style={{ height: 28 }}
                  autoFocus
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') void savePreset();
                    if (e.key === 'Escape') setPresetName(null);
                  }}
                  aria-label="Nombre del preset"
                />
                <button className="btn primary sm" onClick={() => void savePreset()}>
                  Guardar
                </button>
              </div>
            )}
            {project.tracks.length > 1 && (
              <div className="col" style={{ gap: 6, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
                <span className="lbl">Aplicar también a</span>
                {project.tracks
                  .filter((t) => t.id !== track.id)
                  .map((t) => (
                    <label key={t.id} className="row" style={{ gap: 6 }}>
                      <input type="checkbox" checked={copyTargets.includes(t.id)} onChange={(e) => setCopyTargets((c) => (e.target.checked ? [...c, t.id] : c.filter((x) => x !== t.id)))} />
                      <span style={{ color: t.color }}>●</span> {t.name}
                    </label>
                  ))}
                <button className="btn sm" disabled={!copyTargets.length} onClick={copyTo}>
                  Copiar movimiento a {copyTargets.length} pista(s)
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ── Efectos ─────────────────────────────────────────────────
function FxSection({ title, on, toggle, help, children }: { title: string; on: boolean; toggle: (v: boolean) => void; help: string; children: React.ReactNode }) {
  return (
    <div className={`insp-section ${on ? '' : 'off'}`}>
      <header>
        <span>
          {title} <Help text={help} />
        </span>
        <Switch on={on} onChange={toggle} tip={`Activar/desactivar ${title}`} />
      </header>
      <div className="body">{children}</div>
    </div>
  );
}

function FxPanel({ track }: { track: Track }) {
  const set = useTrackSetter(track);
  const fx = track.effects;
  const S = FxSection;
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">Cadena de efectos de «{track.name}»</span>
        <button
          className="btn sm"
          onClick={async () => (await confirmDialog('Restablecer efectos', '¿Volver a los valores por defecto (todo apagado)?')) && set((t) => void (t.effects = defaultEffects()))}
        >
          Restablecer
        </button>
      </div>
      <TemplatesSection track={track} />
      <div className="insp-section">
        <header>Ganancia de entrada</header>
        <div className="body">
          <Param label="Trim" value={fx.trim} min={-24} max={24} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.effects.trim = v), 'trim')} tip="Control de ganancia previo a los efectos" />
        </div>
      </div>
      <S title="Filtro pasa altos" on={fx.hpf.on} toggle={(v) => set((t) => void (t.effects.hpf.on = v))} help="BiquadFilter highpass: elimina graves por debajo del corte.">
        <Param label="Corte" value={fx.hpf.freq} min={20} max={5000} log unit=" Hz" digits={0} onChange={(v) => set((t) => void (t.effects.hpf.freq = v), 'hpf')} />
        <Param label="Resonancia" value={fx.hpf.q} min={0.3} max={12} onChange={(v) => set((t) => void (t.effects.hpf.q = v), 'hpfq')} />
      </S>
      <S title="Filtro pasa bajos" on={fx.lpf.on} toggle={(v) => set((t) => void (t.effects.lpf.on = v))} help="BiquadFilter lowpass: elimina agudos por encima del corte.">
        <Param label="Corte" value={fx.lpf.freq} min={200} max={20000} log unit=" Hz" digits={0} onChange={(v) => set((t) => void (t.effects.lpf.freq = v), 'lpf')} />
        <Param label="Resonancia" value={fx.lpf.q} min={0.3} max={12} onChange={(v) => set((t) => void (t.effects.lpf.q = v), 'lpfq')} />
      </S>
      <S title="Ecualizador" on={fx.eq.on} toggle={(v) => set((t) => void (t.effects.eq.on = v))} help="EQ de 3 bandas: shelf grave (200 Hz), campana media ajustable y shelf agudo (5 kHz).">
        <Param label="Graves" value={fx.eq.low} min={-18} max={18} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.effects.eq.low = v), 'eql')} />
        <Param label="Medios" value={fx.eq.mid} min={-18} max={18} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.effects.eq.mid = v), 'eqm')} />
        <Param label="Frec. medios" value={fx.eq.midFreq} min={200} max={8000} log unit=" Hz" digits={0} onChange={(v) => set((t) => void (t.effects.eq.midFreq = v), 'eqf')} />
        <Param label="Agudos" value={fx.eq.high} min={-18} max={18} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.effects.eq.high = v), 'eqh')} />
      </S>
      <S title="Compresor" on={fx.comp.on} toggle={(v) => set((t) => void (t.effects.comp.on = v))} help="DynamicsCompressor: reduce el rango dinámico. Nota: el compresor del navegador aplica ganancia de compensación automática.">
        <Param label="Umbral" value={fx.comp.threshold} min={-60} max={0} step={0.5} unit=" dB" digits={1} onChange={(v) => set((t) => void (t.effects.comp.threshold = v), 'ct')} />
        <Param label="Ratio" value={fx.comp.ratio} min={1} max={20} step={0.1} unit=":1" digits={1} onChange={(v) => set((t) => void (t.effects.comp.ratio = v), 'cr')} />
        <Param label="Ataque" value={fx.comp.attack} min={0.001} max={0.5} step={0.001} unit=" s" digits={3} onChange={(v) => set((t) => void (t.effects.comp.attack = v), 'ca')} />
        <Param label="Relajación" value={fx.comp.release} min={0.02} max={1} step={0.01} unit=" s" onChange={(v) => set((t) => void (t.effects.comp.release = v), 'crl')} />
        <Param label="Ganancia" value={fx.comp.makeup} min={-12} max={12} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((t) => void (t.effects.comp.makeup = v), 'cm')} />
      </S>
      <S title="Delay / Eco" on={fx.delay.on} toggle={(v) => set((t) => void (t.effects.delay.on = v))} help="DelayNode con realimentación. Modo Eco: repeticiones que se oscurecen (filtro en la realimentación).">
        <div className="seg">
          {(['delay', 'echo'] as const).map((m) => (
            <button key={m} className={fx.delay.mode === m ? 'on' : ''} onClick={() => set((t) => void (t.effects.delay.mode = m))}>
              {m === 'delay' ? 'Delay' : 'Eco'}
            </button>
          ))}
        </div>
        <Param label="Tiempo" value={fx.delay.time} min={0.01} max={2} step={0.001} unit=" s" digits={3} onChange={(v) => set((t) => void (t.effects.delay.time = v), 'dt')} />
        <Param label="Realiment." value={fx.delay.feedback} min={0} max={0.92} onChange={(v) => set((t) => void (t.effects.delay.feedback = v), 'df')} />
        <Param label="Mezcla" value={fx.delay.mix} min={0} max={1} onChange={(v) => set((t) => void (t.effects.delay.mix = v), 'dm')} />
      </S>
      <S title="Reverb" on={fx.reverb.on} toggle={(v) => set((t) => void (t.effects.reverb.on = v))} help="Reverb por convolución con respuesta al impulso generada. Se mezcla como campo difuso (no espacializado) para dar sensación de sala; más mezcla = más lejanía.">
        <Param label="Tamaño" value={fx.reverb.decay} min={0.3} max={8} step={0.05} unit=" s" onChange={(v) => set((t) => void (t.effects.reverb.decay = Math.round(v * 20) / 20), 'rd')} tip="Tiempo de decaimiento (RT60)" />
        <Param label="Pre-delay" value={fx.reverb.preDelay} min={0} max={0.2} step={0.001} unit=" s" digits={3} onChange={(v) => set((t) => void (t.effects.reverb.preDelay = v), 'rp')} />
        <Param label="Amortig." value={fx.reverb.damping} min={0} max={1} onChange={(v) => set((t) => void (t.effects.reverb.damping = Math.round(v * 20) / 20), 'rdm')} tip="Absorción de agudos de la sala" />
        <Param label="Mezcla" value={fx.reverb.mix} min={0} max={1} onChange={(v) => set((t) => void (t.effects.reverb.mix = v), 'rm')} />
      </S>
    </>
  );
}

// ── Proyecto ────────────────────────────────────────────────
function ProjectPanel() {
  const project = useStore((s) => s.project)!;
  const update = useStore((s) => s.update);
  const set = (fn: (p: Project) => void, c?: string) => update(fn, { coalesce: c });
  const [rate, setRate] = useState(getEngine().rate);
  return (
    <>
      <div className="insp-section">
        <header>Proyecto</header>
        <div className="body">
          <label className="field">
            <span className="lbl">Nombre</span>
            <input className="input" value={project.name} onChange={(e) => set((p) => void (p.name = e.target.value), 'pname')} onKeyDown={(e) => e.stopPropagation()} />
          </label>
        </div>
      </div>
      <div className="insp-section">
        <header>
          <span>
            Motor espacial <Help text="Elige cómo se renderiza la posición de cada fuente. Afecta a la escucha y a la exportación." />
          </span>
        </header>
        <div className="body">
          {(
            [
              ['stereo', 'Paneo estéreo convencional', 'StereoPannerNode. Solo izquierda-derecha: no hay delante/detrás ni arriba/abajo.'],
              ['spatial3d', 'Movimiento espacial 3D', 'PannerNode equal-power con distancia. Posicionamiento 3D, funciona en altavoces, sin filtrado HRTF.'],
              ['binaural', 'Renderizado binaural (HRTF)', 'PannerNode HRTF: filtros de cabeza/oídos para percibir delante, detrás y elevación. Escuchar con auriculares.'],
            ] as [RenderMode, string, string][]
          ).map(([m, l, d]) => (
            <label key={m} className="row" style={{ alignItems: 'flex-start', gap: 8, cursor: 'pointer' }}>
              <input type="radio" name="rmode" checked={project.renderMode === m} onChange={() => set((p) => void (p.renderMode = m))} style={{ marginTop: 3 }} />
              <span>
                <b>{l}</b>
                <br />
                <span className="dim" style={{ fontSize: 11 }}>{d}</span>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="insp-section">
        <header>
          <span>
            Estilo de movimiento <Help text="8D: plano horizontal, sin elevación, un movimiento activo a la vez por pista. 16D: elevación, todos los tipos y combinación simultánea de movimientos." />
          </span>
          <div className="seg">
            {(['8D', '16D'] as const).map((s) => (
              <button key={s} className={project.style === s ? 'on' : ''} onClick={() => set((p) => void (p.style = s))}>
                {s}
              </button>
            ))}
          </div>
        </header>
        <div className="body">
          <Param label="Intensidad global" value={project.spatialAmount} min={0} max={1} def={1} onChange={(v) => set((p) => void (p.spatialAmount = v), 'samt')} tip="Escala la amplitud espacial de todas las pistas" />
        </div>
      </div>
      <div className="insp-section">
        <header>Máster</header>
        <div className="body">
          <Param label="Volumen" value={project.masterVolume} min={-36} max={6} step={0.1} unit=" dB" digits={1} def={0} onChange={(v) => set((p) => void (p.masterVolume = v), 'mvol')} />
          <label className="row" data-tip="Limitador de picos a -1.5 dBFS para evitar saturación (se aplica también al exportar)">
            <input type="checkbox" checked={project.limiter} onChange={(e) => set((p) => void (p.limiter = e.target.checked))} /> Limitador anti-saturación
          </label>
        </div>
      </div>
      <div className="insp-section">
        <header>
          <span>
            Velocidad de reproducción <Help text="Solo para escuchar (varispeed: cambia también el tono). No afecta a la exportación." />
          </span>
        </header>
        <div className="body">
          <div className="seg">
            {[0.5, 0.75, 1, 1.25, 1.5].map((r) => (
              <button
                key={r}
                className={rate === r ? 'on' : ''}
                onClick={() => {
                  getEngine().setRate(r);
                  setRate(r);
                }}
              >
                {r}×
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="dim" style={{ fontSize: 11, lineHeight: 1.6 }}>
        Frecuencia del motor en tiempo real: {getEngine().sampleRate} Hz.
      </div>
    </>
  );
}
