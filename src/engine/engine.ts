import type { Project, Track } from '../types';
import { evalTrack, projectDuration, type TrackFrame } from './evaluate';
import {
  anchorFrame,
  applyMaster,
  applyTrackStatic,
  buildMaster,
  buildTrackNodes,
  disconnectAll,
  frameParams,
  rampFrame,
  setFrameNow,
  type MasterNodes,
  type TrackNodes,
} from './graph';

/** Resolución temporal de las automatizaciones en tiempo real (fotogramas por segundo). */
const CONTROL_RATE = 100;
/** Ventana de anticipación del planificador (s): latencia máxima de un cambio de parámetro. */
const LOOKAHEAD = 0.12;
const TICK_MS = 25;

interface LiveTrack {
  id: string;
  nodes: TrackNodes;
  meter: AnalyserNode;
  source: AudioBufferSourceNode | null;
  scheduledUntil: number; // tiempo de canción hasta el que se han programado rampas
}

export interface Levels {
  master: [number, number]; // pico L/R lineal
  masterRms: [number, number];
  tracks: Record<string, number>;
}

/**
 * Motor de reproducción en tiempo real.
 * - Las fuentes se arrancan con start(when, offset) sobre el mismo reloj → sincronía a nivel de muestra.
 * - Un planificador con anticipación programa rampas lineales de posición/ganancia/paneo
 *   evaluando exactamente la misma función (evalTrack) que usa la exportación.
 */
export class AudioEngine {
  ctx: AudioContext;
  master: MasterNodes;
  splitter: ChannelSplitterNode;
  meterL: AnalyserNode;
  meterR: AnalyserNode;
  buffers = new Map<string, AudioBuffer>(); // fileId → buffer
  tracks = new Map<string, LiveTrack>();
  project: Project | null = null;
  playing = false;
  bypass = false;
  rate = 1;
  private startCtxTime = 0;
  private startSongTime = 0;
  private pausedAt = 0;
  private timer: number | null = null;
  private endListeners = new Set<() => void>();
  private meterBuf = new Float32Array(2048);

  constructor() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    const L = this.ctx.listener;
    if (L.positionX) {
      L.positionX.value = 0;
      L.positionY.value = 0;
      L.positionZ.value = 0;
      L.forwardX.value = 0;
      L.forwardY.value = 0;
      L.forwardZ.value = -1;
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    }
    this.master = buildMaster(this.ctx);
    this.splitter = this.ctx.createChannelSplitter(2);
    this.meterL = this.ctx.createAnalyser();
    this.meterR = this.ctx.createAnalyser();
    this.meterL.fftSize = this.meterR.fftSize = 2048;
    this.master.out.connect(this.ctx.destination);
    this.master.out.connect(this.splitter);
    this.splitter.connect(this.meterL, 0);
    this.splitter.connect(this.meterR, 1);
  }

  get sampleRate() {
    return this.ctx.sampleRate;
  }

  async resume() {
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  onEnded(fn: () => void) {
    this.endListeners.add(fn);
    return () => this.endListeners.delete(fn);
  }

  setBuffer(fileId: string, buf: AudioBuffer) {
    this.buffers.set(fileId, buf);
  }

  /** Sincroniza el grafo con el estado del proyecto. Llamar en cada cambio. */
  setProject(project: Project | null) {
    const prev = this.project;
    this.project = project;
    if (!project) {
      this.stop();
      for (const lt of this.tracks.values()) disconnectAll(lt.nodes);
      this.tracks.clear();
      return;
    }
    if (prev && prev.id !== project.id) {
      this.stop();
      this.pausedAt = 0;
    }
    const ids = new Set(project.tracks.map((t) => t.id));
    // eliminar pistas borradas
    for (const [id, lt] of this.tracks) {
      if (!ids.has(id)) {
        this.stopSource(lt);
        disconnectAll(lt.nodes);
        lt.meter.disconnect();
        this.tracks.delete(id);
      }
    }
    applyMaster(this.ctx, this.master, project, true);
    for (const t of project.tracks) {
      let lt = this.tracks.get(t.id);
      if (!lt) {
        const nodes = buildTrackNodes(this.ctx);
        const meter = this.ctx.createAnalyser();
        meter.fftSize = 1024;
        nodes.out.connect(this.master.input);
        nodes.out.connect(meter);
        lt = { id: t.id, nodes, meter, source: null, scheduledUntil: 0 };
        this.tracks.set(t.id, lt);
        applyTrackStatic(this.ctx, nodes, t, project, { smooth: false, bypass: this.bypass });
        if (this.playing) this.startSource(lt, t, this.getTime());
      } else {
        applyTrackStatic(this.ctx, lt.nodes, t, project, { smooth: true, bypass: this.bypass });
        // si se desplazó la región o se (des)activó la pista durante la reproducción, rearrancar su fuente
        if (this.playing) {
          const srcInfo = (lt.source as any)?._av as { offset: number; active: boolean } | undefined;
          if (!srcInfo || srcInfo.offset !== t.offset || srcInfo.active !== t.active) {
            this.stopSource(lt);
            this.startSource(lt, t, this.getTime());
          }
        }
      }
    }
    if (!this.playing) this.applyFramesNow(this.pausedAt);
  }

  setBypass(b: boolean) {
    this.bypass = b;
    if (this.project) this.setProject(this.project);
  }

  setRate(r: number) {
    const t = this.getTime();
    const was = this.playing;
    if (was) this.pause();
    this.rate = r;
    this.pausedAt = t;
    if (was) this.play(t);
  }

  get duration() {
    return this.project ? projectDuration(this.project) : 0;
  }

  getTime(): number {
    if (!this.playing) return this.pausedAt;
    return this.startSongTime + (this.ctx.currentTime - this.startCtxTime) * this.rate;
  }

  private songToCtx(songT: number) {
    return this.startCtxTime + (songT - this.startSongTime) / this.rate;
  }

  private startSource(lt: LiveTrack, track: Track, songT: number) {
    if (!track.active) return;
    const buf = this.buffers.get(track.fileId);
    if (!buf) return;
    const local = songT - track.offset;
    if (local >= buf.duration) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = this.rate;
    src.connect(lt.nodes.input);
    (src as any)._av = { offset: track.offset, active: track.active };
    if (local >= 0) src.start(this.songToCtx(songT), local);
    else src.start(this.songToCtx(track.offset), 0);
    lt.source = src;
  }

  private stopSource(lt: LiveTrack) {
    if (lt.source) {
      try {
        lt.source.stop();
      } catch {
        /* ya detenida */
      }
      lt.source.disconnect();
      lt.source = null;
    }
  }

  async play(from?: number) {
    if (!this.project) return;
    await this.resume();
    if (this.playing) this.pause();
    const start = Math.max(0, from ?? this.pausedAt);
    if (start >= this.duration) return;
    this.playing = true;
    this.startSongTime = start;
    this.startCtxTime = this.ctx.currentTime + 0.06; // pequeño margen para arrancar todo a la vez
    for (const t of this.project.tracks) {
      const lt = this.tracks.get(t.id);
      if (!lt) continue;
      for (const p of frameParams(lt.nodes)) p.cancelScheduledValues(0);
      const f0 = evalTrack(this.project, t, start);
      setFrameNow(lt.nodes, f0);
      anchorFrame(lt.nodes, f0, this.ctx.currentTime);
      lt.scheduledUntil = start;
      this.startSource(lt, t, start);
    }
    this.tick();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
  }

  pause() {
    if (!this.playing) return;
    this.pausedAt = Math.min(this.getTime(), this.duration);
    this.halt();
    this.applyFramesNow(this.pausedAt);
  }

  stop() {
    this.halt();
    this.pausedAt = 0;
    this.applyFramesNow(0);
  }

  seek(t: number) {
    const time = Math.max(0, Math.min(t, this.duration));
    if (this.playing) {
      this.halt();
      this.pausedAt = time;
      void this.play(time);
    } else {
      this.pausedAt = time;
      this.applyFramesNow(time);
    }
  }

  private halt() {
    this.playing = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    for (const lt of this.tracks.values()) {
      this.stopSource(lt);
      for (const p of frameParams(lt.nodes)) p.cancelScheduledValues(0);
    }
  }

  private applyFramesNow(t: number) {
    if (!this.project) return;
    for (const tr of this.project.tracks) {
      const lt = this.tracks.get(tr.id);
      if (lt) setFrameNow(lt.nodes, evalTrack(this.project, tr, t));
    }
  }

  /** Planificador: programa rampas hasta currentTime + LOOKAHEAD. */
  private tick() {
    if (!this.playing || !this.project) return;
    const now = this.getTime();
    if (now >= this.duration) {
      this.halt();
      this.pausedAt = 0;
      this.applyFramesNow(0);
      this.endListeners.forEach((f) => f());
      return;
    }
    const horizon = now + LOOKAHEAD * this.rate;
    const step = 1 / CONTROL_RATE;
    for (const t of this.project.tracks) {
      const lt = this.tracks.get(t.id);
      if (!lt) continue;
      // si el planificador se retrasó (pestaña en segundo plano), retomamos desde "ahora"
      if (lt.scheduledUntil < now) lt.scheduledUntil = now;
      while (lt.scheduledUntil < horizon) {
        const st = lt.scheduledUntil + step;
        rampFrame(lt.nodes, evalTrack(this.project, t, st), this.songToCtx(st));
        lt.scheduledUntil = st;
      }
    }
  }

  /**
   * Posición REAL del motor para el visualizador: se lee el valor actual de los AudioParam
   * del PannerNode / StereoPanner (lo que está sonando ahora), no una animación paralela.
   */
  readEngineFrame(trackId: string): { x: number; y: number; z: number; pan: number } | null {
    const lt = this.tracks.get(trackId);
    if (!lt) return null;
    const p = lt.nodes.panner;
    if (!p.positionX) return null;
    return { x: p.positionX.value, y: p.positionY.value, z: p.positionZ.value, pan: lt.nodes.stereo.pan.value };
  }

  evalFrame(track: Track, t: number): TrackFrame | null {
    return this.project ? evalTrack(this.project, track, t) : null;
  }

  getLevels(): Levels {
    const peak = (a: AnalyserNode) => {
      const buf = this.meterBuf.subarray(0, a.fftSize);
      a.getFloatTimeDomainData(buf);
      let p = 0;
      let s = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = Math.abs(buf[i]);
        if (v > p) p = v;
        s += buf[i] * buf[i];
      }
      return [p, Math.sqrt(s / buf.length)] as const;
    };
    const [pl, rl] = peak(this.meterL);
    const [pr, rr] = peak(this.meterR);
    const tracks: Record<string, number> = {};
    for (const [id, lt] of this.tracks) tracks[id] = peak(lt.meter)[0];
    return { master: [pl, pr], masterRms: [rl, rr], tracks };
  }

  dropUnusedBuffers(keep: Set<string>) {
    for (const k of [...this.buffers.keys()]) if (!keep.has(k)) this.buffers.delete(k);
  }
}

let engine: AudioEngine | null = null;
export function getEngine(): AudioEngine {
  if (!engine) engine = new AudioEngine();
  return engine;
}
