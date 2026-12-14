import type { Project, Track } from '../types';
import { dbToGain, isAudible, type TrackFrame } from './evaluate';
import { generateImpulse } from './impulse';

/**
 * Cadena de procesamiento por pista. Se construye igual en AudioContext (tiempo real)
 * y en OfflineAudioContext (exportación), de modo que lo que se oye es lo que se exporta.
 *
 *  source → trim → HPF → LPF → EQ(3) → Comp → makeup → [Delay/Eco] → fader → autoGain ┬→ mono → aire → Panner(HRTF/EqualPower) → spatialG ┐
 *                                                                                    ├→ StereoPanner ──────────────────────────→ stereoG  ├→ procG ┐
 *                                                                                    └→ reverbSend → preDelay → Convolver → reverbWet ───────┘        ├→ out → meter
 *  source → origFader ──────────────────────────────────────────────────────────────────────────────────────────────────────→ origG ─────────────────┘
 *
 * Todos los efectos están siempre conectados; activar/desactivar solo cambia parámetros,
 * así la latencia es idéntica en todas las pistas (sin desincronización) y no hay clics.
 */
export interface TrackNodes {
  input: GainNode;
  trim: GainNode;
  hpf: BiquadFilterNode;
  lpf: BiquadFilterNode;
  eqLow: BiquadFilterNode;
  eqMid: BiquadFilterNode;
  eqHigh: BiquadFilterNode;
  comp: DynamicsCompressorNode;
  makeup: GainNode;
  delayDry: GainNode;
  delay: DelayNode;
  delayFb: GainNode;
  delayFilter: BiquadFilterNode;
  delayWet: GainNode;
  fader: GainNode;
  autoGain: GainNode;
  mono: GainNode;
  air: BiquadFilterNode;
  panner: PannerNode;
  spatialG: GainNode;
  stereo: StereoPannerNode;
  stereoG: GainNode;
  revSend: GainNode;
  revPre: DelayNode;
  convolver: ConvolverNode;
  revWet: GainNode;
  procG: GainNode;
  origFader: GainNode;
  origG: GainNode;
  out: GainNode;
  irKey: string;
  nyq: number;
}

export interface MasterNodes {
  input: GainNode;
  gain: GainNode;
  limiter: DynamicsCompressorNode;
  out: GainNode;
}

export function buildTrackNodes(ctx: BaseAudioContext): TrackNodes {
  const g = () => ctx.createGain();
  const n: TrackNodes = {
    input: g(),
    trim: g(),
    hpf: ctx.createBiquadFilter(),
    lpf: ctx.createBiquadFilter(),
    eqLow: ctx.createBiquadFilter(),
    eqMid: ctx.createBiquadFilter(),
    eqHigh: ctx.createBiquadFilter(),
    comp: ctx.createDynamicsCompressor(),
    makeup: g(),
    delayDry: g(),
    delay: ctx.createDelay(2.5),
    delayFb: g(),
    delayFilter: ctx.createBiquadFilter(),
    delayWet: g(),
    fader: g(),
    autoGain: g(),
    mono: g(),
    air: ctx.createBiquadFilter(),
    panner: ctx.createPanner(),
    spatialG: g(),
    stereo: ctx.createStereoPanner(),
    stereoG: g(),
    revSend: g(),
    revPre: ctx.createDelay(1),
    convolver: ctx.createConvolver(),
    revWet: g(),
    procG: g(),
    origFader: g(),
    origG: g(),
    out: g(),
    irKey: '',
    nyq: ctx.sampleRate / 2,
  };
  n.hpf.type = 'highpass';
  n.lpf.type = 'lowpass';
  n.eqLow.type = 'lowshelf';
  n.eqLow.frequency.value = 200;
  n.eqMid.type = 'peaking';
  n.eqMid.Q.value = 0.8;
  n.eqHigh.type = 'highshelf';
  n.eqHigh.frequency.value = 5000;
  n.delayFilter.type = 'lowpass';
  n.air.type = 'lowpass';
  n.air.Q.value = 0.5;
  // suma mono antes del panner: el espacializador posiciona una fuente puntual
  n.mono.channelCount = 1;
  n.mono.channelCountMode = 'explicit';
  n.mono.channelInterpretation = 'speakers';
  n.panner.distanceModel = 'inverse';
  n.panner.refDistance = 1;
  n.panner.maxDistance = 100;
  n.convolver.normalize = false;

  // cadena serie
  n.input.connect(n.trim).connect(n.hpf).connect(n.lpf).connect(n.eqLow).connect(n.eqMid).connect(n.eqHigh).connect(n.comp).connect(n.makeup);
  // delay/eco con realimentación filtrada
  n.makeup.connect(n.delayDry).connect(n.fader);
  n.makeup.connect(n.delay);
  n.delay.connect(n.delayFilter).connect(n.delayFb).connect(n.delay);
  n.delayFilter.connect(n.delayWet).connect(n.fader);
  n.fader.connect(n.autoGain);
  // ruta espacial
  n.autoGain.connect(n.mono).connect(n.air).connect(n.panner).connect(n.spatialG).connect(n.procG);
  // ruta estéreo convencional
  n.autoGain.connect(n.stereo).connect(n.stereoG).connect(n.procG);
  // reverb por envío (no espacializada: campo difuso)
  n.autoGain.connect(n.revSend).connect(n.revPre).connect(n.convolver).connect(n.revWet).connect(n.procG);
  n.procG.connect(n.out);
  // ruta original (comparación A/B)
  n.input.connect(n.origFader).connect(n.origG).connect(n.out);
  return n;
}

export function buildMaster(ctx: BaseAudioContext): MasterNodes {
  const m: MasterNodes = {
    input: ctx.createGain(),
    gain: ctx.createGain(),
    limiter: ctx.createDynamicsCompressor(),
    out: ctx.createGain(),
  };
  m.input.connect(m.gain).connect(m.limiter).connect(m.out);
  return m;
}

function setP(p: AudioParam, v: number, ctx: BaseAudioContext, smooth: boolean) {
  if (!Number.isFinite(v)) return;
  if (smooth && ctx instanceof AudioContext) {
    p.cancelScheduledValues(ctx.currentTime);
    p.setTargetAtTime(v, ctx.currentTime, 0.015);
  } else {
    p.value = v;
  }
}

export function applyMaster(ctx: BaseAudioContext, m: MasterNodes, project: Project, smooth: boolean) {
  setP(m.gain.gain, dbToGain(project.masterVolume), ctx, smooth);
  const L = m.limiter;
  if (project.limiter) {
    L.threshold.value = -1.5;
    L.knee.value = 0;
    L.ratio.value = 20;
    L.attack.value = 0.002;
    L.release.value = 0.12;
  } else {
    L.threshold.value = 0;
    L.knee.value = 0;
    L.ratio.value = 1;
    L.attack.value = 0.003;
    L.release.value = 0.25;
  }
}

const irCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
function getIR(ctx: BaseAudioContext, decay: number, damping: number) {
  let m = irCache.get(ctx);
  if (!m) irCache.set(ctx, (m = new Map()));
  const key = `${decay.toFixed(2)}|${damping.toFixed(2)}`;
  let b = m.get(key);
  if (!b) {
    b = generateImpulse(ctx, decay, damping);
    m.set(key, b);
  }
  return { key, buf: b };
}

/** Aplica los parámetros no automatizados (efectos, fader, ruteo, modos). */
export function applyTrackStatic(
  ctx: BaseAudioContext,
  n: TrackNodes,
  track: Track,
  project: Project,
  opts: { smooth: boolean; bypass: boolean },
) {
  const fx = track.effects;
  const s = opts.smooth;
  const nyq = ctx.sampleRate / 2;
  setP(n.trim.gain, dbToGain(fx.trim), ctx, s);
  // Apagado = identidad exacta: un pasa-altos a 0 Hz y un pasa-bajos en Nyquist tienen función de transferencia 1.
  setP(n.hpf.frequency, fx.hpf.on ? fx.hpf.freq : 0, ctx, s);
  setP(n.hpf.Q, fx.hpf.on ? fx.hpf.q : 0.707, ctx, s);
  setP(n.lpf.frequency, fx.lpf.on ? Math.min(fx.lpf.freq, nyq - 1) : nyq, ctx, s);
  setP(n.lpf.Q, fx.lpf.on ? fx.lpf.q : 0.707, ctx, s);
  setP(n.eqLow.gain, fx.eq.on ? fx.eq.low : 0, ctx, s);
  setP(n.eqMid.gain, fx.eq.on ? fx.eq.mid : 0, ctx, s);
  setP(n.eqMid.frequency, fx.eq.midFreq, ctx, s);
  setP(n.eqHigh.gain, fx.eq.on ? fx.eq.high : 0, ctx, s);
  const c = n.comp;
  if (fx.comp.on) {
    c.threshold.value = fx.comp.threshold;
    c.ratio.value = fx.comp.ratio;
    c.attack.value = fx.comp.attack;
    c.release.value = fx.comp.release;
    c.knee.value = 6;
    setP(n.makeup.gain, dbToGain(fx.comp.makeup), ctx, s);
  } else {
    c.threshold.value = 0;
    c.ratio.value = 1;
    c.knee.value = 0;
    setP(n.makeup.gain, 1, ctx, s);
  }
  // delay / eco
  const d = fx.delay;
  setP(n.delay.delayTime, d.time, ctx, s);
  setP(n.delayFb.gain, d.on ? Math.min(0.92, d.feedback) : 0, ctx, s);
  setP(n.delayFilter.frequency, d.mode === 'echo' ? 3200 : Math.min(18000, nyq - 100), ctx, s);
  setP(n.delayWet.gain, d.on ? d.mix : 0, ctx, s);
  setP(n.delayDry.gain, d.on ? 1 - d.mix * 0.5 : 1, ctx, s);
  // reverb
  const r = fx.reverb;
  if (r.on) {
    const { key, buf } = getIR(ctx, r.decay, r.damping);
    if (n.irKey !== key) {
      n.convolver.buffer = buf;
      n.irKey = key;
    }
  }
  setP(n.revPre.delayTime, r.preDelay, ctx, s);
  setP(n.revSend.gain, r.on ? 1 : 0, ctx, s);
  setP(n.revWet.gain, r.on ? r.mix : 0, ctx, s);

  // mute / solo / activa
  const audible = isAudible(project, track) ? 1 : 0;
  setP(n.fader.gain, dbToGain(track.volume) * audible, ctx, s);
  setP(n.origFader.gain, dbToGain(track.volume) * audible * dbToGain(fx.trim), ctx, s);

  // modo de render
  const spatialOn = track.spatial.enabled && project.renderMode !== 'stereo';
  n.panner.panningModel = project.renderMode === 'binaural' ? 'HRTF' : 'equalpower';
  n.panner.rolloffFactor = track.spatial.distanceCues ? 1 : 0;
  setP(n.spatialG.gain, spatialOn ? 1 : 0, ctx, s);
  setP(n.stereoG.gain, spatialOn ? 0 : 1, ctx, s);
  setP(n.procG.gain, opts.bypass ? 0 : 1, ctx, s);
  setP(n.origG.gain, opts.bypass ? 1 : 0, ctx, s);
}

/** Asigna inmediatamente un fotograma (posición, ganancia de automatización, paneo). */
export function setFrameNow(n: TrackNodes, f: TrackFrame) {
  const p = n.panner;
  if (p.positionX) {
    p.positionX.value = f.x;
    p.positionY.value = f.y;
    p.positionZ.value = f.z;
  } else {
    (p as any).setPosition(f.x, f.y, f.z);
  }
  n.autoGain.gain.value = f.autoGain;
  n.stereo.pan.value = f.pan;
  n.air.frequency.value = Math.min(f.airCutoff, n.nyq);
}

/** Fija un punto de partida en la línea de tiempo de los AudioParam (ancla para las rampas). */
export function anchorFrame(n: TrackNodes, f: TrackFrame, when: number) {
  const p = n.panner;
  if (p.positionX) {
    p.positionX.setValueAtTime(f.x, when);
    p.positionY.setValueAtTime(f.y, when);
    p.positionZ.setValueAtTime(f.z, when);
  }
  n.autoGain.gain.setValueAtTime(f.autoGain, when);
  n.stereo.pan.setValueAtTime(f.pan, when);
  n.air.frequency.setValueAtTime(Math.min(f.airCutoff, n.nyq), when);
}

/** Programa una rampa lineal hasta el fotograma en el tiempo de contexto `when`. */
export function rampFrame(n: TrackNodes, f: TrackFrame, when: number) {
  const p = n.panner;
  if (p.positionX) {
    p.positionX.linearRampToValueAtTime(f.x, when);
    p.positionY.linearRampToValueAtTime(f.y, when);
    p.positionZ.linearRampToValueAtTime(f.z, when);
  } else {
    (p as any).setPosition(f.x, f.y, f.z);
  }
  n.autoGain.gain.linearRampToValueAtTime(f.autoGain, when);
  n.stereo.pan.linearRampToValueAtTime(f.pan, when);
  n.air.frequency.linearRampToValueAtTime(Math.min(f.airCutoff, n.nyq), when);
}

export function frameParams(n: TrackNodes): AudioParam[] {
  const p = n.panner;
  const list = [n.autoGain.gain, n.stereo.pan, n.air.frequency];
  if (p.positionX) list.push(p.positionX, p.positionY, p.positionZ);
  return list;
}

export function disconnectAll(n: TrackNodes) {
  for (const v of Object.values(n)) {
    if (v instanceof AudioNode) {
      try {
        v.disconnect();
      } catch {
        /* ignore */
      }
    }
  }
}
