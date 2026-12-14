import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { BUILTIN_PRESETS, CATEGORIES, type Preset } from '../engine/presets';
import { makeParams, MOTION_INFO } from '../engine/motion';
import { evalTrack } from '../engine/evaluate';
import { applyMaster, applyTrackStatic, buildTrackNodes, disconnectAll, type TrackNodes } from '../engine/graph';
import { makeTrack, makeProject } from '../state/defaults';
import { sortPoints } from '../engine/automation';
import { db } from '../storage/db';
import type { Project, Track } from '../types';
import { uid } from '../util';
import { confirmDialog, fitCanvas, Icon } from './common';
import { useRaf } from './transport';

const PREVIEW_SEC = 8;

/** Construye una pista virtual con los movimientos del preset aplicados en [start, start+dur]. */
export function presetToTrack(preset: Preset, base: Track, start: number, dur: number): Track {
  const t: Track = structuredClone(base);
  for (const c of preset.clips) {
    const rs = c.relStart ?? 0;
    const rd = c.relDur ?? 1 - rs;
    t.motions.push({ id: uid('m'), type: c.type, start: start + rs * dur, duration: rd * dur, params: makeParams(c.type, c.params), enabled: true });
  }
  if (preset.keyframes) {
    const mk = (v: number, u: number) => ({ id: uid('k'), t: start + u * dur, v, curve: 'smooth' as const });
    const kf = preset.keyframes;
    const outside = (pts: Track['lanes']['azimuth']['points']) => pts.filter((p) => p.t < start || p.t > start + dur);
    t.lanes.azimuth.points = sortPoints([...outside(t.lanes.azimuth.points), ...kf.map((k) => mk(k.az, k.u))]);
    t.lanes.elevation.points = sortPoints([...outside(t.lanes.elevation.points), ...kf.map((k) => mk(k.el, k.u))]);
    t.lanes.distance.points = sortPoints([...outside(t.lanes.distance.points), ...kf.map((k) => mk(k.dist, k.u))]);
  }
  return t;
}

// ── Previsualización REAL: ruido rosa (o la pista seleccionada) por el mismo grafo HRTF ──
let preview: { nodes: TrackNodes; src: AudioBufferSourceNode; id: string; t0: number } | null = null;
let pinkCache: AudioBuffer | null = null;
function pinkNoise(ctx: AudioContext) {
  if (pinkCache && pinkCache.sampleRate === ctx.sampleRate) return pinkCache;
  const len = ctx.sampleRate * PREVIEW_SEC;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    // modulación rítmica para que el movimiento sea fácil de seguir
    const gate = 0.35 + 0.65 * Math.pow(Math.abs(Math.sin((Math.PI * i) / (ctx.sampleRate * 0.25))), 4);
    d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.09 * gate;
    b6 = w * 0.115926;
  }
  pinkCache = b;
  return b;
}

export function stopPreview() {
  if (!preview) return;
  try {
    preview.src.stop();
  } catch {
    /* noop */
  }
  disconnectAll(preview.nodes);
  preview = null;
}

async function startPreview(preset: Preset, project: Project | null, sourceTrack: Track | null, onEnd: () => void) {
  stopPreview();
  const engine = getEngine();
  await engine.resume();
  if (engine.playing) engine.pause();
  const ctx = engine.ctx;
  const proj: Project = project ? structuredClone(project) : makeProject('preview', 'binaural', '16D', 48000);
  proj.style = '16D';
  if (!project) proj.renderMode = 'binaural';
  const base = makeTrack({ name: 'preview', fileId: '', fileName: '', duration: PREVIEW_SEC, index: 0 });
  const tr = presetToTrack(preset, base, 0, PREVIEW_SEC);
  proj.tracks = [tr];
  const nodes = buildTrackNodes(ctx);
  applyTrackStatic(ctx, nodes, tr, proj, { smooth: false, bypass: false });
  applyMaster(ctx, engine.master, project ?? proj, false);
  nodes.out.connect(engine.master.input);
  const n = PREVIEW_SEC * 100 + 1;
  const cx = new Float32Array(n), cy = new Float32Array(n), cz = new Float32Array(n), ca = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = evalTrack(proj, tr, (i / (n - 1)) * PREVIEW_SEC);
    cx[i] = f.x;
    cy[i] = f.y;
    cz[i] = f.z;
    ca[i] = Math.min(f.airCutoff, ctx.sampleRate / 2);
  }
  const t0 = ctx.currentTime + 0.05;
  nodes.panner.positionX.setValueCurveAtTime(cx, t0, PREVIEW_SEC);
  nodes.panner.positionY.setValueCurveAtTime(cy, t0, PREVIEW_SEC);
  nodes.panner.positionZ.setValueCurveAtTime(cz, t0, PREVIEW_SEC);
  nodes.air.frequency.setValueCurveAtTime(ca, t0, PREVIEW_SEC);
  const src = ctx.createBufferSource();
  const buf = sourceTrack ? engine.buffers.get(sourceTrack.fileId) : null;
  src.buffer = buf ?? pinkNoise(ctx);
  src.connect(nodes.input);
  const off = buf ? Math.max(0, Math.min(engine.getTime() - (sourceTrack?.offset ?? 0), buf.duration - PREVIEW_SEC)) : 0;
  src.start(t0, off, PREVIEW_SEC);
  const id = preset.id;
  src.onended = () => {
    if (preview?.id === id) {
      stopPreview();
      onEnd();
    }
  };
  preview = { nodes, src, id, t0 };
}

export function Library() {
  const project = useStore((s) => s.project);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const toast = useStore((s) => s.toast);
  const [cat, setCat] = useState('Todos');
  const [userPresets, setUserPresets] = useState<Preset[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [useTrackAudio, setUseTrackAudio] = useState(true);
  const [targets, setTargets] = useState<string[]>(selectedTrackId ? [selectedTrackId] : []);
  const [rangeMode, setRangeMode] = useState<'track' | 'selection' | 'cursor'>('track');

  const reload = () => db.allPresets().then((p) => setUserPresets(p));
  useEffect(() => {
    void reload();
    return () => stopPreview();
  }, []);

  const all = [...BUILTIN_PRESETS, ...userPresets.map((p) => ({ ...p, category: 'Mis presets' }))];
  const shown = cat === 'Todos' ? all : all.filter((p) => p.category === cat);
  const srcTrack = project && useTrackAudio ? project.tracks.find((t) => t.id === selectedTrackId) ?? null : null;

  const apply = (preset: Preset) => {
    if (!project) return;
    const st = useStore.getState();
    const now = getEngine().getTime();
    const needs16 = preset.clips.some((c) => !MOTION_INFO[c.type].style8D);
    st.update((p) => {
      p.tracks = p.tracks.map((t) => {
        if (!targets.includes(t.id)) return t;
        let a = t.offset;
        let b = t.offset + t.duration;
        if (rangeMode === 'selection' && p.selection) [a, b] = [p.selection.start, p.selection.end];
        if (rangeMode === 'cursor') [a, b] = [now, Math.min(now + 16, t.offset + t.duration)];
        if (b - a < 0.5) b = a + 0.5;
        return presetToTrack(preset, t, a, b - a);
      });
    });
    toast(`«${preset.name}» aplicado a ${targets.length} pista(s).${needs16 && project.style === '8D' ? ' Atención: algunos movimientos requieren modo 16D.' : ''}`, 'success');
  };

  return (
    <div className="page">
      <h1 style={{ fontSize: 26 }}>Biblioteca de movimientos</h1>
      <p className="muted">Previsualiza cada preset con sonido real a través del motor binaural (usa auriculares) y aplícalo a una o varias pistas.</p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '14px 0' }}>
        <div className="seg">
          {['Todos', ...CATEGORIES].map((c) => (
            <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      {project ? (
        <div className="card" style={{ marginBottom: 14, padding: 14 }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 14 }}>
            <span className="lbl">Aplicar a</span>
            {project.tracks.map((t) => (
              <label key={t.id} className="row" style={{ gap: 5 }}>
                <input type="checkbox" checked={targets.includes(t.id)} onChange={(e) => setTargets((x) => (e.target.checked ? [...x, t.id] : x.filter((i) => i !== t.id)))} />
                <span style={{ color: t.color }}>●</span> {t.name}
              </label>
            ))}
            <span className="dim">|</span>
            <select className="input" style={{ height: 28 }} value={rangeMode} onChange={(e) => setRangeMode(e.target.value as typeof rangeMode)}>
              <option value="track">Toda la región de la pista</option>
              <option value="selection" disabled={!project.selection}>
                Región seleccionada
              </option>
              <option value="cursor">16 s desde el cursor</option>
            </select>
            <label className="row" style={{ gap: 5 }} data-tip="Previsualizar con el audio de la pista seleccionada (desde la posición del cursor) en lugar de ruido rosa">
              <input type="checkbox" checked={useTrackAudio} onChange={(e) => setUseTrackAudio(e.target.checked)} /> Previsualizar con la pista seleccionada
            </label>
          </div>
        </div>
      ) : (
        <div className="notice" style={{ marginBottom: 14 }}>
          Abre un proyecto para aplicar presets a sus pistas. La previsualización funciona siempre (con ruido rosa rítmico).
        </div>
      )}
      <div className="libgrid">
        {shown.map((p) => (
          <div key={p.id} className={`card preset ${playing === p.id ? 'playing' : ''}`} data-testid={`preset-${p.id}`}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{p.name}</b>
              <span className="tag">{p.category}</span>
            </div>
            <PresetCanvas preset={p} live={playing === p.id} />
            <span className="dim" style={{ fontSize: 11, minHeight: 30, lineHeight: 1.4 }}>{p.description}</span>
            <div className="row" style={{ gap: 6 }}>
              <button
                className="btn sm"
                onClick={async () => {
                  if (playing === p.id) {
                    stopPreview();
                    setPlaying(null);
                    return;
                  }
                  await startPreview(p, project, srcTrack, () => setPlaying(null));
                  setPlaying(p.id);
                }}
              >
                {playing === p.id ? <Icon.stop /> : <Icon.headphones />} {playing === p.id ? 'Detener' : 'Previsualizar'}
              </button>
              {project && (
                <button className="btn primary sm" disabled={!targets.length} onClick={() => apply(p)}>
                  Aplicar
                </button>
              )}
              {p.custom && (
                <button
                  className="iconbtn"
                  style={{ marginLeft: 'auto' }}
                  data-tip="Eliminar preset"
                  onClick={async () => {
                    if (await confirmDialog('Eliminar preset', `¿Eliminar «${p.name}»?`, { danger: true, ok: 'Eliminar' })) {
                      await db.deletePreset(p.id);
                      void reload();
                    }
                  }}
                >
                  <Icon.trash />
                </button>
              )}
            </div>
          </div>
        ))}
        {shown.length === 0 && <div className="empty">Aún no hay presets propios. Guárdalos desde el editor: pestaña Movimiento → «Guardar preset».</div>}
      </div>
    </div>
  );
}

/** Dibujo de la trayectoria (vista superior) calculada con evalTrack; durante la previsualización el punto lee el PannerNode real. */
function PresetCanvas({ preset, live }: { preset: Preset; live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const path = useRef<{ x: number; z: number; y: number }[]>([]);
  useEffect(() => {
    const proj = makeProject('p', 'binaural', '16D', 48000);
    const tr = presetToTrack(preset, makeTrack({ name: '', fileId: '', fileName: '', duration: PREVIEW_SEC, index: 0 }), 0, PREVIEW_SEC);
    proj.tracks = [tr];
    const pts = [];
    for (let i = 0; i <= 240; i++) {
      const f = evalTrack(proj, tr, (i / 240) * PREVIEW_SEC);
      pts.push({ x: f.x, z: f.z, y: f.y });
    }
    path.current = pts;
  }, [preset]);
  useRaf(() => {
    const c = ref.current;
    if (!c) return;
    const w = c.parentElement?.clientWidth ?? 200;
    const h = 110;
    const g = fitCanvas(c, w, h);
    g.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const k = h / 2 / 4.5;
    g.strokeStyle = '#1b1e2b';
    for (const r of [1, 2, 3, 4]) {
      g.beginPath();
      g.arc(cx, cy, r * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#2a2e40';
    g.beginPath();
    g.arc(cx, cy, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c4b5fd';
    g.fillRect(cx - 1, cy - 9, 2, 5);
    const pts = path.current;
    g.lineWidth = 1.5;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const e = (b.y + 3) / 6;
      g.strokeStyle = `rgba(${Math.round(139 - 105 * e)},${Math.round(92 + 119 * e)},${Math.round(246 - 8 * e)},${0.25 + 0.6 * (i / pts.length)})`;
      g.beginPath();
      g.moveTo(cx + a.x * k, cy + a.z * k);
      g.lineTo(cx + b.x * k, cy + b.z * k);
      g.stroke();
    }
    g.lineWidth = 1;
    if (live && preview) {
      const p = preview.nodes.panner;
      const x = p.positionX.value;
      const z = p.positionZ.value;
      g.fillStyle = '#22d3ee';
      g.shadowColor = '#22d3ee';
      g.shadowBlur = 14;
      g.beginPath();
      g.arc(cx + x * k, cy + z * k, 5, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
    }
  }, [live]);
  return (
    <div style={{ width: '100%' }}>
      <canvas ref={ref} />
    </div>
  );
}

