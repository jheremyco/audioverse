import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { evalLane, sortPoints } from '../engine/automation';
import type { CurveType, Project, Track } from '../types';
import { clamp, fmtTime, uid } from '../util';
import { confirmDialog, fitCanvas, Help, Icon, Param } from './common';
import { transport, usePlaying, useRaf } from './transport';

/**
 * Editor de trayectoria SENCILLO: en lugar de dibujar puntos en tres carriles,
 * el usuario coloca el cursor en un momento y arrastra la fuente alrededor de la cabeza
 * (o pulsa una dirección). Se crea/actualiza un keyframe de posición (azimut + elevación +
 * distancia a la vez) en ese instante. También permite grabar el movimiento en vivo.
 */

const SNAP = 0.08; // s: un keyframe a menos de esta distancia del cursor se edita en vez de crear otro
const MAXD = 5;

const DIRS: { label: string; az: number; el?: number }[] = [
  { label: '↖ Frente-izq', az: -45 },
  { label: '↑ Frente', az: 0 },
  { label: '↗ Frente-der', az: 45 },
  { label: '← Izquierda', az: -90 },
  { label: '⦿ Arriba', az: 0, el: 60 },
  { label: '→ Derecha', az: 90 },
  { label: '↙ Atrás-izq', az: -135 },
  { label: '↓ Atrás', az: 180 },
  { label: '↘ Atrás-der', az: 135 },
];

export function dirName(az: number): string {
  const a = ((((az + 180) % 360) + 360) % 360) - 180;
  const names = ['Atrás', 'Atrás-izq', 'Izquierda', 'Frente-izq', 'Frente', 'Frente-der', 'Derecha', 'Atrás-der', 'Atrás'];
  return names[Math.round((a + 180) / 45)];
}

const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

interface Key {
  t: number;
  az: number;
  el: number;
  dist: number;
  curve: CurveType;
}

/** Agrupa los puntos de los carriles azimut/elevación/distancia por instante. */
function collectKeys(track: Track): Key[] {
  const L = track.lanes;
  const times: number[] = [];
  for (const l of [L.azimuth, L.elevation, L.distance])
    for (const p of l.points) if (!times.some((t) => Math.abs(t - p.t) < 0.002)) times.push(p.t);
  times.sort((a, b) => a - b);
  return times.map((t) => {
    const azp = L.azimuth.points.find((p) => Math.abs(p.t - t) < 0.002);
    return {
      t,
      az: evalLane(L.azimuth.points, t, track.spatial.azimuth),
      el: evalLane(L.elevation.points, t, track.spatial.elevation),
      dist: evalLane(L.distance.points, t, track.spatial.distance),
      curve: azp?.curve ?? 'smooth',
    };
  });
}

/** Posición definida por la trayectoria (keyframes o posición base) en el instante t. */
function trajAt(track: Track, t: number) {
  const L = track.lanes;
  return {
    az: evalLane(L.azimuth.points, t, track.spatial.azimuth),
    el: evalLane(L.elevation.points, t, track.spatial.elevation),
    dist: evalLane(L.distance.points, t, track.spatial.distance),
  };
}

/** Crea o actualiza el keyframe de posición en el instante t (modifica la pista recibida). */
export function upsertKey(track: Track, t: number, pos: { az?: number; el?: number; dist?: number }, curve: CurveType, snap = SNAP) {
  const L = track.lanes;
  const keys = collectKeys(track);
  const near = keys.find((k) => Math.abs(k.t - t) <= snap);
  const tk = Math.max(0, near ? near.t : t);
  const cur = trajAt(track, tk);
  // primer keyframe después del inicio: fijamos también el punto de partida (posición actual)
  if (!keys.length && tk - track.offset > 0.05) {
    const t0 = Math.max(0, track.offset);
    L.azimuth.points.push({ id: uid('k'), t: t0, v: track.spatial.azimuth, curve });
    L.elevation.points.push({ id: uid('k'), t: t0, v: track.spatial.elevation, curve });
    L.distance.points.push({ id: uid('k'), t: t0, v: track.spatial.distance, curve });
  }
  let az = pos.az ?? cur.az;
  if (pos.az !== undefined) {
    // camino más corto desde el keyframe anterior (sin vueltas inesperadas)
    const prev = [...keys].reverse().find((k) => k.t < tk - 0.002);
    const ref = prev ? prev.az : cur.az;
    az = ref + wrap180(pos.az - ref);
    while (az > 360) az -= 360;
    while (az < -360) az += 360;
  }
  const vals = { azimuth: az, elevation: clamp(pos.el ?? cur.el, -90, 90), distance: clamp(pos.dist ?? cur.dist, 0.3, 10) };
  for (const lane of ['azimuth', 'elevation', 'distance'] as const) {
    const rest = L[lane].points.filter((p) => Math.abs(p.t - tk) > 0.002);
    const keep = near ? L[lane].points.find((p) => Math.abs(p.t - tk) <= 0.002) : undefined;
    rest.push({ id: keep?.id ?? uid('k'), t: tk, v: Math.round(vals[lane] * 100) / 100, curve: near && keep ? keep.curve : curve });
    L[lane].points = sortPoints(rest);
  }
  return tk;
}

export function TrajectoryPanel({ track, project }: { track: Track; project: Project }) {
  const update = useStore((s) => s.update);
  const toast = useStore((s) => s.toast);
  const playing = usePlaying();
  const [curve, setCurve] = useState<CurveType>('smooth');
  const [rec, setRec] = useState(false);
  const timeRef = useRef<HTMLSpanElement>(null);
  const keys = collectKeys(track);
  const [now, setNow] = useState(getEngine().getTime());
  const is16 = project.style === '16D';

  // reloj del cursor (re-render a ~10 fps para resaltar el keyframe actual)
  const last = useRef(0);
  useRaf((ts) => {
    const t = getEngine().getTime();
    if (timeRef.current) timeRef.current.textContent = fmtTime(t);
    if (ts - last.current > 100) {
      last.current = ts;
      setNow(t);
    }
  });

  const setTrack = (fn: (t: Track) => void, coalesce?: string) =>
    update(
      (p) => {
        const t = p.tracks.find((x) => x.id === track.id);
        if (t) fn(t);
      },
      { coalesce },
    );

  const place = (pos: { az?: number; el?: number; dist?: number }, coalesce?: string) => {
    const t = getEngine().getTime();
    setTrack((tr) => void upsertKey(tr, t, pos, curve, rec ? 0.05 : SNAP), coalesce);
  };

  const cur = keys.find((k) => Math.abs(k.t - now) <= SNAP);
  const pos = trajAt(track, now);
  const idx = keys.findIndex((k) => k.t > now + 0.01);
  const prevKey = [...keys].reverse().find((k) => k.t < now - 0.01);
  const nextKey = idx >= 0 ? keys[idx] : undefined;

  const removeKey = (t: number) =>
    setTrack((tr) => {
      for (const l of ['azimuth', 'elevation', 'distance'] as const) tr.lanes[l].points = tr.lanes[l].points.filter((p) => Math.abs(p.t - t) > 0.002);
    });

  const setKeyCurve = (t: number, c: CurveType) =>
    setTrack((tr) => {
      for (const l of ['azimuth', 'elevation', 'distance'] as const) for (const p of tr.lanes[l].points) if (Math.abs(p.t - t) <= 0.002) p.curve = c;
    });

  const toggleRec = async () => {
    if (rec) {
      setRec(false);
      return;
    }
    setRec(true);
    if (!getEngine().playing) await transport.play();
    toast('Grabando: mantén pulsada la fuente y muévela mientras suena la música. Suelta para dejar de grabar.', 'info');
  };
  useEffect(() => {
    if (!playing && rec) setRec(false);
  }, [playing, rec]);

  return (
    <div className="traj" data-testid="trajectory">
      <div className="insp-section">
        <header>
          <span>
            Trayectoria con keyframes <Help text="Un keyframe guarda dónde está la fuente en un momento. Entre dos keyframes la fuente se desplaza sola, de forma suave." />
          </span>
          <span className="tag">{keys.length} keyframes</span>
        </header>
        <div className="body">
          <ol className="dim" style={{ fontSize: 11, lineHeight: 1.55, margin: 0, paddingLeft: 16 }}>
            <li>Coloca el cursor en el momento deseado (toca la regla o usa los botones ◀ ▶).</li>
            <li>Arrastra la fuente alrededor de la cabeza o pulsa una dirección.</li>
            <li>Listo: se crea el keyframe. Repite en otro momento y la fuente viajará de uno a otro.</li>
          </ol>
          <div className="row" style={{ justifyContent: 'space-between', gap: 4 }}>
            <button className="iconbtn" disabled={!prevKey} onClick={() => prevKey && transport.seek(prevKey.t)} data-tip="Keyframe anterior" aria-label="Keyframe anterior">
              ⏮
            </button>
            <button className="btn sm" onClick={() => transport.seek(getEngine().getTime() - 1)} aria-label="Retroceder 1 s">
              −1 s
            </button>
            <span className="clock" style={{ fontSize: 14, minWidth: 96, padding: '3px 8px' }} ref={timeRef} />
            <button className="btn sm" onClick={() => transport.seek(getEngine().getTime() + 1)} aria-label="Avanzar 1 s">
              +1 s
            </button>
            <button className="iconbtn" disabled={!nextKey} onClick={() => nextKey && transport.seek(nextKey.t)} data-tip="Keyframe siguiente" aria-label="Keyframe siguiente">
              ⏭
            </button>
          </div>
          <TrajPad track={track} project={project} keys={keys} now={now} rec={rec && playing} onPlace={(p, c) => place(p, c)} />
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12 }}>
              {cur ? (
                <b style={{ color: 'var(--cyan)' }}>Editando keyframe {fmtTime(cur.t)}</b>
              ) : (
                <span className="muted">Sin keyframe aquí: al mover la fuente se crea uno</span>
              )}
            </span>
            <span className="dim" style={{ fontSize: 11 }}>
              {dirName(pos.az)} · {pos.dist.toFixed(1)} m{is16 && Math.abs(pos.el) > 1 ? ` · ${pos.el > 0 ? '↑' : '↓'}${Math.abs(pos.el).toFixed(0)}°` : ''}
            </span>
          </div>
          <div className="dirgrid">
            {DIRS.map((d) => (
              <button
                key={d.label}
                disabled={d.el !== undefined && !is16}
                onClick={() => place(d.el !== undefined ? { el: d.el } : { az: d.az, ...(is16 ? { el: 0 } : {}) })}
                data-tip={d.el !== undefined && !is16 ? 'La elevación requiere el estilo 16D' : `Colocar la fuente: ${d.label.slice(2)}`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div className="row" style={{ gap: 4 }}>
            <button className="btn sm grow" style={{ justifyContent: 'center' }} onClick={() => place({ dist: clamp(pos.dist * 0.6, 0.3, 10) })}>
              Más cerca
            </button>
            <button className="btn sm grow" style={{ justifyContent: 'center' }} onClick={() => place({ dist: clamp(pos.dist * 1.6, 0.3, 10) })}>
              Más lejos
            </button>
            {is16 && (
              <button className="btn sm grow" style={{ justifyContent: 'center' }} onClick={() => place({ el: -40 })}>
                Abajo
              </button>
            )}
          </div>
          {is16 && <Param label="Elevación" value={pos.el} min={-90} max={90} step={1} unit="°" digits={0} def={0} onChange={(v) => place({ el: v }, 'trajel' + track.id)} tip="Altura de la fuente en este keyframe" />}
          <Param label="Distancia" value={pos.dist} min={0.3} max={10} step={0.05} unit=" m" def={1.5} onChange={(v) => place({ dist: v }, 'trajd' + track.id)} tip="Distancia de la fuente en este keyframe" />
          <label className="param">
            <span>Transición</span>
            <select className="input" style={{ height: 28, gridColumn: 'span 2' }} value={curve} onChange={(e) => setCurve(e.target.value as CurveType)} data-tip="Cómo viaja la fuente hacia el siguiente keyframe (para los nuevos keyframes)">
              <option value="smooth">Suave (recomendado)</option>
              <option value="linear">Velocidad constante</option>
              <option value="easeIn">Acelerando</option>
              <option value="easeOut">Frenando</option>
              <option value="step">Salto instantáneo</option>
            </select>
          </label>
          <button className={`btn bigbtn rec ${rec ? 'on' : ''}`} onClick={() => void toggleRec()} data-tip="Reproduce la canción y graba la trayectoria mientras mueves la fuente con el dedo o el ratón">
            {rec ? '■ Detener grabación' : '● Grabar movimiento en vivo'}
          </button>
        </div>
      </div>

      <div className="insp-section">
        <header>
          <span>Keyframes de «{track.name}»</span>
          {keys.length > 0 && (
            <button
              className="btn sm"
              onClick={async () => {
                if (await confirmDialog('Borrar trayectoria', `¿Borrar los ${keys.length} keyframes de posición? La fuente volverá a su posición base.`, { danger: true, ok: 'Borrar' }))
                  setTrack((tr) => {
                    tr.lanes.azimuth.points = [];
                    tr.lanes.elevation.points = [];
                    tr.lanes.distance.points = [];
                  });
              }}
            >
              <Icon.trash /> Borrar todos
            </button>
          )}
        </header>
        <div className="body">
          {keys.length === 0 ? (
            <span className="dim" style={{ fontSize: 11 }}>Todavía no hay keyframes. La fuente se queda en su posición base.</span>
          ) : (
            <div className="kflist">
              {keys.map((k) => (
                <div key={k.t} className={`kfrow ${Math.abs(k.t - now) <= SNAP ? 'cur' : ''}`} onClick={() => transport.seek(k.t)} data-tip="Ir a este keyframe">
                  <span style={{ fontFamily: 'ui-monospace, monospace' }}>{fmtTime(k.t)}</span>
                  <span>
                    {dirName(k.az)} · {k.dist.toFixed(1)} m{is16 && Math.abs(k.el) > 1 ? ` · ${k.el > 0 ? '↑' : '↓'}${Math.abs(k.el).toFixed(0)}°` : ''}
                  </span>
                  <select className="input" value={k.curve} onClick={(e) => e.stopPropagation()} onChange={(e) => setKeyCurve(k.t, e.target.value as CurveType)} aria-label="Transición">
                    <option value="smooth">Suave</option>
                    <option value="linear">Constante</option>
                    <option value="easeIn">Acelera</option>
                    <option value="easeOut">Frena</option>
                    <option value="step">Salto</option>
                  </select>
                  <button
                    className="iconbtn"
                    style={{ width: 24, height: 24 }}
                    aria-label="Borrar keyframe"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeKey(k.t);
                    }}
                  >
                    <Icon.trash />
                  </button>
                </div>
              ))}
            </div>
          )}
          <button className="btn sm" onClick={() => useStore.getState().setOpenLane(track.id, 'azimuth')} data-tip="Edición avanzada: carriles de automatización en la línea de tiempo">
            Ver en la línea de tiempo (avanzado)
          </button>
        </div>
      </div>
    </div>
  );
}

/** Vista superior arrastrable con la trayectoria y los keyframes. */
function TrajPad(props: { track: Track; project: Project; keys: Key[]; now: number; rec: boolean; onPlace: (p: { az: number; dist: number }, coalesce?: string) => void }) {
  const { rec } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ az: number; dist: number } | null>(null);
  const recTimer = useRef<number | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useRaf(() => {
    const c = ref.current;
    const w = Math.min(260, wrapRef.current?.clientWidth ?? 240);
    if (!c) return;
    const size = w;
    const g = fitCanvas(c, size, size);
    const cx = size / 2;
    const k = (size / 2 - 14) / MAXD;
    const { track: tr, now } = propsRef.current;
    g.fillStyle = '#07080c';
    g.fillRect(0, 0, size, size);
    g.strokeStyle = '#1e2232';
    for (const r of [1, 2, 3, 4, 5]) {
      g.beginPath();
      g.arc(cx, cx, r * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#5b6077';
    g.font = '600 10px system-ui';
    g.textAlign = 'center';
    g.fillText('FRENTE', cx, 11);
    g.fillText('DETRÁS', cx, size - 4);
    g.textAlign = 'left';
    g.fillText('IZQ', 3, cx + 3);
    g.textAlign = 'right';
    g.fillText('DER', size - 3, cx + 3);
    g.textAlign = 'left';
    const toXY = (az: number, d: number) => {
      const a = (az * Math.PI) / 180;
      const dd = Math.min(MAXD, d);
      return [cx + Math.sin(a) * dd * k, cx - Math.cos(a) * dd * k];
    };
    // trayectoria completa
    const ks = propsRef.current.keys;
    if (ks.length > 1) {
      g.strokeStyle = 'rgba(139,92,246,.55)';
      g.lineWidth = 2;
      g.beginPath();
      const t0 = ks[0].t;
      const t1 = ks[ks.length - 1].t;
      for (let i = 0; i <= 200; i++) {
        const p = trajAt(tr, t0 + ((t1 - t0) * i) / 200);
        const [x, y] = toXY(p.az, p.dist);
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.lineWidth = 1;
    }
    // keyframes numerados
    ks.forEach((kf, i) => {
      const [x, y] = toXY(kf.az, kf.dist);
      g.fillStyle = Math.abs(kf.t - now) <= SNAP ? '#22d3ee' : '#c4b5fd';
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#8b90a6';
      g.font = '9px system-ui';
      g.fillText(String(i + 1), x + 6, y - 4);
    });
    // oyente
    g.fillStyle = '#2a2e40';
    g.beginPath();
    g.arc(cx, cx, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c4b5fd';
    g.beginPath();
    g.moveTo(cx, cx - 14);
    g.lineTo(cx - 4, cx - 8);
    g.lineTo(cx + 4, cx - 8);
    g.fill();
    // posición real del motor (incluye movimientos automáticos)
    const live = getEngine().readEngineFrame(tr.id);
    if (live && (live.x || live.z)) {
      const lx = cx + Math.max(-MAXD, Math.min(MAXD, live.x)) * k;
      const ly = cx + Math.max(-MAXD, Math.min(MAXD, live.z)) * k;
      g.strokeStyle = '#22d3ee';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(lx, ly, 10, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 1;
    }
    // posición de la trayectoria en el cursor (lo que se edita)
    const p = dragging.current ?? trajAt(tr, getEngine().getTime());
    const [x, y] = toXY(p.az, p.dist);
    g.fillStyle = tr.color;
    g.shadowColor = tr.color;
    g.shadowBlur = 14;
    g.beginPath();
    g.arc(x, y, 9, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke();
    g.lineWidth = 1;
    if (propsRef.current.rec) {
      g.fillStyle = '#f43f5e';
      g.beginPath();
      g.arc(14, 14, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fda4af';
      g.font = '600 10px system-ui';
      g.fillText('REC', 23, 18);
    }
  });

  const posFromEvent = (e: { clientX: number; clientY: number }) => {
    const c = ref.current!;
    const rect = c.getBoundingClientRect();
    const size = rect.width;
    const k = (size / 2 - 14) / MAXD;
    const dx = (e.clientX - rect.left - size / 2) / k;
    const dy = -(e.clientY - rect.top - size / 2) / k;
    return { az: Math.round((Math.atan2(dx, dy) * 180) / Math.PI), dist: clamp(Math.round(Math.hypot(dx, dy) * 20) / 20, 0.3, 10) };
  };

  const stopRec = () => {
    if (recTimer.current) clearInterval(recTimer.current);
    recTimer.current = null;
  };
  useEffect(() => stopRec, []);

  return (
    <div ref={wrapRef} style={{ display: 'flex', justifyContent: 'center' }}>
      <canvas
        ref={ref}
        data-testid="traj-pad"
        style={{ borderRadius: 12, border: '1px solid var(--line)', cursor: 'grab', touchAction: 'none' }}
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          const p = posFromEvent(e);
          dragging.current = p;
          const key = 'pad' + Date.now();
          if (rec) {
            props.onPlace(p, key);
            recTimer.current = window.setInterval(() => dragging.current && propsRef.current.onPlace(dragging.current, key), 200);
          }
          (e.currentTarget as HTMLElement).dataset.key = key;
        }}
        onPointerMove={(e) => {
          if (!dragging.current) return;
          dragging.current = posFromEvent(e);
        }}
        onPointerUp={(e) => {
          const p = dragging.current;
          dragging.current = null;
          if (recTimer.current) {
            stopRec();
            return;
          }
          if (p) props.onPlace(posFromEvent(e), (e.currentTarget as HTMLElement).dataset.key);
        }}
        onPointerCancel={() => {
          dragging.current = null;
          stopRec();
        }}
      />
    </div>
  );
}
