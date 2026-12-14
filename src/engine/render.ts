import type { Project } from '../types';
import { evalTrack, projectDuration } from './evaluate';
import { applyMaster, applyTrackStatic, buildMaster, buildTrackNodes } from './graph';

const OFFLINE_CONTROL_RATE = 200; // puntos de automatización por segundo en la exportación

export interface RenderOptions {
  sampleRate: number;
  start: number;
  end: number;
  includeTail: boolean;
  onProgress?: (p: number) => void;
}

export function tailLength(project: Project): number {
  let tail = 0;
  for (const t of project.tracks) {
    if (!t.active) continue;
    if (t.effects.reverb.on) tail = Math.max(tail, t.effects.reverb.decay + t.effects.reverb.preDelay);
    if (t.effects.delay.on) {
      const fb = Math.min(0.92, t.effects.delay.feedback);
      const repeats = fb > 0.01 ? Math.log(0.001) / Math.log(fb) : 1;
      tail = Math.max(tail, t.effects.delay.time * repeats);
    }
  }
  return Math.min(6, tail);
}

/**
 * Renderiza la mezcla completa en un OfflineAudioContext con EXACTAMENTE el mismo grafo
 * que la reproducción en tiempo real (HRTF incluido). Las automatizaciones se escriben
 * como curvas de AudioParam generadas con evalTrack (la misma función del motor).
 */
export async function renderProject(
  project: Project,
  buffers: Map<string, AudioBuffer>,
  opts: RenderOptions,
): Promise<AudioBuffer> {
  const sr = opts.sampleRate;
  const t0 = Math.max(0, opts.start);
  const t1 = Math.min(opts.end, projectDuration(project));
  if (t1 <= t0) throw new Error('El rango de exportación está vacío.');
  const tail = opts.includeTail ? tailLength(project) : 0;
  const dur = t1 - t0 + tail;
  const length = Math.ceil(dur * sr);
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length, sampleRate: sr });

  const master = buildMaster(ctx);
  applyMaster(ctx, master, project, false);
  master.out.connect(ctx.destination);

  const nPts = Math.max(2, Math.ceil(dur * OFFLINE_CONTROL_RATE) + 1);
  for (const track of project.tracks) {
    if (!track.active) continue;
    const buf = buffers.get(track.fileId);
    if (!buf) throw new Error(`Falta el audio de la pista "${track.name}".`);
    const nodes = buildTrackNodes(ctx);
    applyTrackStatic(ctx, nodes, track, project, { smooth: false, bypass: false });
    nodes.out.connect(master.input);

    // curvas de automatización
    const cx = new Float32Array(nPts);
    const cy = new Float32Array(nPts);
    const cz = new Float32Array(nPts);
    const cg = new Float32Array(nPts);
    const cp = new Float32Array(nPts);
    const ca = new Float32Array(nPts);
    const nyq = sr / 2;
    for (let i = 0; i < nPts; i++) {
      const st = t0 + (i / (nPts - 1)) * dur;
      const f = evalTrack(project, track, st);
      cx[i] = f.x;
      cy[i] = f.y;
      cz[i] = f.z;
      cg[i] = f.autoGain;
      cp[i] = f.pan;
      ca[i] = Math.min(f.airCutoff, nyq);
    }
    const p = nodes.panner;
    if (p.positionX) {
      p.positionX.setValueCurveAtTime(cx, 0, dur);
      p.positionY.setValueCurveAtTime(cy, 0, dur);
      p.positionZ.setValueCurveAtTime(cz, 0, dur);
    } else {
      (p as any).setPosition(cx[0], cy[0], cz[0]);
    }
    nodes.autoGain.gain.setValueCurveAtTime(cg, 0, dur);
    nodes.stereo.pan.setValueCurveAtTime(cp, 0, dur);
    nodes.air.frequency.setValueCurveAtTime(ca, 0, dur);

    // fuente sincronizada
    const local = t0 - track.offset;
    if (local >= buf.duration) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(nodes.input);
    if (local >= 0) src.start(0, local);
    else if (track.offset < t1) src.start(track.offset - t0, 0);
  }

  // progreso mediante suspensiones periódicas del contexto offline
  if (opts.onProgress) {
    const steps = 40;
    const quantum = 128 / sr;
    for (let i = 1; i < steps; i++) {
      const at = Math.floor(((dur * i) / steps) / quantum) * quantum;
      if (at <= 0 || at >= dur) continue;
      ctx
        .suspend(at)
        .then(() => {
          opts.onProgress!(at / dur);
          return ctx.resume();
        })
        .catch(() => {
          /* navegadores sin suspend() offline: sin progreso intermedio */
        });
    }
  }
  const out = await ctx.startRendering();
  opts.onProgress?.(1);
  return out;
}
