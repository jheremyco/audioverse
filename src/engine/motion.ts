import type { MotionClip, MotionParams, MotionType, SpatialStyle } from '../types';

export type ParamKey = keyof MotionParams;

export interface MotionInfo {
  label: string;
  description: string;
  params: ParamKey[];
  style8D: boolean; // disponible en modo 8D (plano horizontal)
  defaults: Partial<MotionParams>;
}

export const DEFAULT_PARAMS: MotionParams = {
  speed: 0.1,
  intensity: 1,
  direction: 1,
  depth: 0.5,
  distance: 1,
  smoothness: 0.5,
  repeat: 1,
  startAngle: -90,
  endAngle: 90,
  seed: 1,
};

export const MOTION_INFO: Record<MotionType, MotionInfo> = {
  leftRight: {
    label: 'Izquierda → Derecha',
    description: 'Barrido lateral desde el punto inicial al final. Con repeticiones > 1 vuelve en vaivén.',
    params: ['intensity', 'repeat', 'startAngle', 'endAngle', 'smoothness', 'distance'],
    style8D: true,
    defaults: { startAngle: -90, endAngle: 90 },
  },
  rightLeft: {
    label: 'Derecha → Izquierda',
    description: 'Barrido lateral inverso.',
    params: ['intensity', 'repeat', 'startAngle', 'endAngle', 'smoothness', 'distance'],
    style8D: true,
    defaults: { startAngle: 90, endAngle: -90 },
  },
  circular: {
    label: 'Circular',
    description: 'Gira continuamente alrededor del oyente en el plano horizontal a velocidad constante.',
    params: ['speed', 'direction', 'startAngle', 'distance', 'smoothness'],
    style8D: true,
    defaults: { speed: 0.125, startAngle: 0 },
  },
  orbital: {
    label: 'Orbital',
    description: 'Órbita elíptica inclinada: gira alrededor de la cabeza subiendo y bajando, acercándose y alejándose.',
    params: ['speed', 'direction', 'depth', 'intensity', 'distance', 'smoothness'],
    style8D: false,
    defaults: { speed: 0.1, depth: 0.6, intensity: 0.5, startAngle: 0 },
  },
  rotate360: {
    label: 'Giro 360°',
    description: 'Exactamente N vueltas completas repartidas en la duración del clip.',
    params: ['repeat', 'direction', 'startAngle', 'distance', 'smoothness'],
    style8D: true,
    defaults: { repeat: 1, startAngle: 0 },
  },
  frontBack: {
    label: 'Delante → Atrás',
    description: 'Viaja desde el frente hasta detrás del oyente pasando por un lateral (dirección elige el lado).',
    params: ['intensity', 'direction', 'repeat', 'smoothness', 'distance'],
    style8D: true,
    defaults: { startAngle: 0, endAngle: 180 },
  },
  backFront: {
    label: 'Atrás → Delante',
    description: 'Viaja desde detrás hasta el frente pasando por un lateral.',
    params: ['intensity', 'direction', 'repeat', 'smoothness', 'distance'],
    style8D: true,
    defaults: { startAngle: 180, endAngle: 0 },
  },
  topDown: {
    label: 'Arriba → Abajo',
    description: 'Desplazamiento vertical descendente (elevación).',
    params: ['intensity', 'repeat', 'startAngle', 'endAngle', 'smoothness', 'distance'],
    style8D: false,
    defaults: { startAngle: 60, endAngle: -40 },
  },
  bottomUp: {
    label: 'Abajo → Arriba',
    description: 'Desplazamiento vertical ascendente (elevación).',
    params: ['intensity', 'repeat', 'startAngle', 'endAngle', 'smoothness', 'distance'],
    style8D: false,
    defaults: { startAngle: -40, endAngle: 60 },
  },
  diagonal: {
    label: 'Diagonal',
    description: 'Combina barrido lateral y vertical a la vez (abajo-izquierda → arriba-derecha por defecto).',
    params: ['intensity', 'depth', 'repeat', 'startAngle', 'endAngle', 'smoothness', 'distance'],
    style8D: false,
    defaults: { startAngle: -90, endAngle: 90, depth: 0.8 },
  },
  oscillation: {
    label: 'Oscilación',
    description: 'Vaivén sinusoidal continuo alrededor del ángulo central.',
    params: ['speed', 'intensity', 'startAngle', 'distance', 'smoothness'],
    style8D: true,
    defaults: { speed: 0.25, intensity: 0.8, startAngle: 0 },
  },
  approach: {
    label: 'Acercamiento',
    description: 'La fuente llega desde lejos hasta muy cerca del oyente.',
    params: ['intensity', 'repeat', 'smoothness', 'distance'],
    style8D: true,
    defaults: {},
  },
  recede: {
    label: 'Alejamiento',
    description: 'La fuente se aleja progresivamente del oyente.',
    params: ['intensity', 'repeat', 'smoothness', 'distance'],
    style8D: true,
    defaults: {},
  },
  envelop: {
    label: 'Envolvente',
    description: 'Rotación completa con ondulación de altura y "respiración" de distancia: rodea al oyente por completo.',
    params: ['speed', 'direction', 'depth', 'intensity', 'distance', 'smoothness'],
    style8D: false,
    defaults: { speed: 0.15, depth: 0.6, intensity: 0.6 },
  },
  random: {
    label: 'Aleatorio controlado',
    description: 'Trayectoria aleatoria suave y reproducible (misma semilla = mismo movimiento).',
    params: ['speed', 'intensity', 'depth', 'seed', 'distance', 'smoothness'],
    style8D: false,
    defaults: { speed: 0.4, intensity: 0.7, depth: 0.4 },
  },
};

export const PARAM_SPECS: Record<ParamKey, { label: string; min: number; max: number; step: number; unit: string; help: string }> = {
  speed: { label: 'Velocidad', min: 0.01, max: 4, step: 0.01, unit: 'Hz', help: 'Ciclos (vueltas u oscilaciones) por segundo.' },
  intensity: { label: 'Intensidad', min: 0, max: 1, step: 0.01, unit: '', help: 'Amplitud del movimiento.' },
  direction: { label: 'Dirección', min: -1, max: 1, step: 2, unit: '', help: '1 = horario / por la derecha, -1 = antihorario / por la izquierda.' },
  depth: { label: 'Profundidad', min: 0, max: 1, step: 0.01, unit: '', help: 'Cantidad de movimiento vertical (elevación).' },
  distance: { label: 'Distancia', min: 0.3, max: 4, step: 0.01, unit: '×', help: 'Multiplicador de la distancia percibida.' },
  smoothness: { label: 'Suavidad', min: 0, max: 1, step: 0.01, unit: '', help: 'Suaviza la curva y los fundidos de entrada/salida del clip.' },
  repeat: { label: 'Repeticiones', min: 1, max: 32, step: 1, unit: '×', help: 'Frecuencia de repetición dentro del clip.' },
  startAngle: { label: 'Punto inicial', min: -180, max: 180, step: 1, unit: '°', help: 'Ángulo inicial (o central en oscilación).' },
  endAngle: { label: 'Punto final', min: -180, max: 180, step: 1, unit: '°', help: 'Ángulo final del barrido.' },
  seed: { label: 'Semilla', min: 1, max: 999, step: 1, unit: '', help: 'Cambia la variación aleatoria.' },
};

export interface MotionOffset {
  az: number;
  el: number;
  distMul: number;
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const smoothstep = (u: number) => u * u * (3 - 2 * u);
const frac = (x: number) => x - Math.floor(x);

/** Curva de barrido con suavidad: mezcla entre lineal y smoothstep. */
function ease(u: number, s: number) {
  return lerp(u, smoothstep(u), s);
}

/** Barrido con repeticiones en vaivén (ping-pong) para evitar saltos. */
function sweep(p: number, repeat: number, s: number) {
  const r = Math.max(1, Math.round(repeat));
  if (p >= 1) return r % 2 === 1 ? 1 : 0;
  const ph = p * r;
  const k = Math.floor(ph);
  let u = ph - k;
  if (k % 2 === 1) u = 1 - u;
  return ease(u, s);
}

// Ruido de valor 1D determinista (interpolación coseno).
function hash(n: number, seed: number) {
  const x = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
  return frac(x) * 2 - 1;
}
function valueNoise(x: number, seed: number) {
  const i = Math.floor(x);
  const f = x - i;
  const u = 0.5 - 0.5 * Math.cos(Math.PI * f);
  return lerp(hash(i, seed), hash(i + 1, seed), u);
}

/** Envolvente de entrada/salida del clip, depende de la suavidad. */
export function clipEnvelope(clip: MotionClip, t: number): number {
  const tau = t - clip.start;
  if (tau < 0 || tau > clip.duration) return 0;
  const fade = clip.params.smoothness * Math.min(2, clip.duration / 4);
  if (fade <= 0.0001) return 1;
  const a = Math.min(1, tau / fade);
  const b = Math.min(1, (clip.duration - tau) / fade);
  return smoothstep(Math.min(a, b));
}

/** Desplazamiento espacial producido por un clip en el instante t (tiempo de canción). */
export function evalMotion(clip: MotionClip, t: number): MotionOffset | null {
  const tau = t - clip.start;
  if (!clip.enabled || tau < 0 || tau > clip.duration || clip.duration <= 0) return null;
  const P = clip.params;
  const p = tau / clip.duration;
  const I = P.intensity;
  const dir = P.direction >= 0 ? 1 : -1;
  const s = P.smoothness;
  let az = 0;
  let el = 0;
  let distMul = 1;
  const TWO_PI = Math.PI * 2;

  switch (clip.type) {
    case 'leftRight':
    case 'rightLeft': {
      az = lerp(P.startAngle, P.endAngle, sweep(p, P.repeat, s)) * I;
      break;
    }
    case 'circular': {
      az = P.startAngle + dir * 360 * P.speed * tau;
      break;
    }
    case 'orbital': {
      const ang = TWO_PI * P.speed * tau;
      az = P.startAngle + dir * (ang * 180) / Math.PI;
      el = P.depth * 45 * Math.sin(ang);
      distMul = 1 + 0.45 * I * Math.cos(ang);
      break;
    }
    case 'rotate360': {
      az = P.startAngle + dir * 360 * Math.max(1, Math.round(P.repeat)) * ease(p, s * 0.5);
      break;
    }
    case 'frontBack':
    case 'backFront': {
      const a0 = clip.type === 'frontBack' ? 0 : 180;
      const a1 = clip.type === 'frontBack' ? 180 : 0;
      az = dir * lerp(a0, a1, sweep(p, P.repeat, s)) * I;
      break;
    }
    case 'topDown':
    case 'bottomUp': {
      el = lerp(P.startAngle, P.endAngle, sweep(p, P.repeat, s)) * I;
      break;
    }
    case 'diagonal': {
      const u = sweep(p, P.repeat, s);
      az = lerp(P.startAngle, P.endAngle, u) * I;
      el = lerp(-40, 40, u) * P.depth;
      break;
    }
    case 'oscillation': {
      az = P.startAngle + I * 90 * Math.sin(TWO_PI * P.speed * tau);
      break;
    }
    case 'approach':
    case 'recede': {
      const far = 1 + 3 * I;
      const near = Math.max(0.25, 1 - 0.7 * I);
      const u = sweep(p, P.repeat, s);
      distMul = clip.type === 'approach' ? lerp(far, near, u) : lerp(near, far, u);
      break;
    }
    case 'envelop': {
      const ang = TWO_PI * P.speed * tau;
      az = P.startAngle + dir * (ang * 180) / Math.PI;
      el = P.depth * 40 * Math.sin(ang * 0.37 + 0.8);
      distMul = 1 + 0.35 * I * Math.sin(ang * 0.5);
      break;
    }
    case 'random': {
      const x = tau * P.speed;
      az = I * 150 * valueNoise(x, P.seed);
      el = P.depth * 40 * valueNoise(x * 0.8 + 50, P.seed + 7);
      distMul = 1 + 0.5 * I * valueNoise(x * 0.6 + 100, P.seed + 13);
      break;
    }
  }
  const env = clipEnvelope(clip, t);
  return {
    az: az * env,
    el: el * env,
    distMul: lerp(1, distMul * P.distance, env),
  };
}

/** Suma (16D) o último clip activo (8D) de todos los movimientos de una pista. */
export function combineMotions(clips: MotionClip[], t: number, style: SpatialStyle): MotionOffset {
  const out: MotionOffset = { az: 0, el: 0, distMul: 1 };
  if (style === '8D') {
    let chosen: MotionClip | null = null;
    for (const c of clips) {
      if (!c.enabled || !MOTION_INFO[c.type].style8D) continue;
      if (t >= c.start && t <= c.start + c.duration && (!chosen || c.start >= chosen.start)) chosen = c;
    }
    if (chosen) {
      const o = evalMotion(chosen, t);
      if (o) {
        out.az = o.az;
        out.distMul = o.distMul;
      }
    }
    return out;
  }
  for (const c of clips) {
    const o = evalMotion(c, t);
    if (!o) continue;
    out.az += o.az;
    out.el += o.el;
    out.distMul *= o.distMul;
  }
  return out;
}

export function makeParams(type: MotionType, overrides: Partial<MotionParams> = {}): MotionParams {
  return { ...DEFAULT_PARAMS, ...MOTION_INFO[type].defaults, ...overrides };
}
