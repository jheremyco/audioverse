import type { AutoPoint, CurveType, LaneParam } from '../types';

export interface LaneSpec {
  label: string;
  unit: string;
  min: number;
  max: number;
  def: number;
  help: string;
}

export const LANE_SPECS: Record<LaneParam, LaneSpec> = {
  volume: { label: 'Volumen', unit: 'dB', min: -60, max: 12, def: 0, help: 'Ganancia relativa al fader de la pista (dB).' },
  pan: { label: 'Paneo', unit: '', min: -1, max: 1, def: 0, help: 'Paneo estéreo adicional (-1 izquierda, +1 derecha).' },
  azimuth: { label: 'Azimut', unit: '°', min: -360, max: 360, def: 0, help: '0° frente, 90° derecha, ±180° detrás, -90° izquierda. Valores fuera de ±180 permiten giros completos.' },
  elevation: { label: 'Elevación', unit: '°', min: -90, max: 90, def: 0, help: 'Ángulo vertical: positivo arriba, negativo abajo.' },
  distance: { label: 'Distancia', unit: 'm', min: 0.3, max: 10, def: 1.5, help: 'Distancia percibida de la fuente al oyente.' },
};

export function shape(curve: CurveType, u: number): number {
  switch (curve) {
    case 'linear':
      return u;
    case 'smooth':
      return 0.5 - 0.5 * Math.cos(Math.PI * u);
    case 'easeIn':
      return u * u;
    case 'easeOut':
      return 1 - (1 - u) * (1 - u);
    case 'step':
      return 0;
  }
}

/** Puntos ordenados por tiempo (se asume orden; usar sortPoints tras editar). */
export function evalLane(points: AutoPoint[], t: number, fallback: number): number {
  const n = points.length;
  if (n === 0) return fallback;
  if (t <= points[0].t) return points[0].v;
  if (t >= points[n - 1].t) return points[n - 1].v;
  // búsqueda binaria del segmento
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  const span = b.t - a.t;
  if (span <= 0) return b.v;
  const u = (t - a.t) / span;
  return a.v + (b.v - a.v) * shape(a.curve, u);
}

export function sortPoints(points: AutoPoint[]): AutoPoint[] {
  return [...points].sort((a, b) => a.t - b.t);
}

export function clampLane(param: LaneParam, v: number): number {
  const s = LANE_SPECS[param];
  return Math.min(s.max, Math.max(s.min, v));
}
