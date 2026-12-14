import type { Project, Track } from '../types';
import { evalLane } from './automation';
import { combineMotions } from './motion';

/**
 * Estado de los parámetros del motor para una pista en un instante.
 * ESTA función es la única fuente de verdad: la usan la reproducción en tiempo real,
 * la exportación offline y el visualizador espacial.
 */
export interface TrackFrame {
  az: number; // grados (tras aplicar intensidad)
  el: number;
  dist: number; // metros
  x: number; // coordenadas Web Audio: x derecha, y arriba, z hacia atrás (frente = -z)
  y: number;
  z: number;
  autoGain: number; // ganancia lineal de la automatización de volumen
  pan: number; // paneo estéreo -1..1 (usado en modo estéreo o con espacialización desactivada)
  airCutoff: number; // Hz del filtro de absorción por distancia
}

const DEG = Math.PI / 180;
export const dbToGain = (db: number) => (db <= -60 ? 0 : Math.pow(10, db / 20));
export const gainToDb = (g: number) => (g <= 0.000001 ? -Infinity : 20 * Math.log10(g));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function polarToXYZ(az: number, el: number, dist: number) {
  const a = az * DEG;
  const e = el * DEG;
  return {
    x: dist * Math.sin(a) * Math.cos(e),
    y: dist * Math.sin(e),
    z: -dist * Math.cos(a) * Math.cos(e),
  };
}

export const AIR_OFF = 1e6;

export function airCutoffFor(dist: number, enabled: boolean) {
  // AIR_OFF se recorta a Nyquist en el grafo → el filtro es transparente
  if (!enabled || dist <= 1) return AIR_OFF;
  return clamp(20000 * Math.pow(1 / dist, 0.75), 2500, 20000);
}

export function evalTrack(project: Project, track: Track, t: number): TrackFrame {
  const sp = track.spatial;
  const L = track.lanes;
  let az = evalLane(L.azimuth.points, t, sp.azimuth);
  let el = evalLane(L.elevation.points, t, sp.elevation);
  let dist = evalLane(L.distance.points, t, sp.distance);
  const laneDb = evalLane(L.volume.points, t, 0);
  const lanePan = evalLane(L.pan.points, t, 0);

  const m = combineMotions(track.motions, t, project.style);
  az += m.az;
  el += m.el;
  dist *= m.distMul;

  const spatialOn = sp.enabled && project.renderMode !== 'stereo';
  // El paneo de la pista se traduce a azimut en los modos 3D (±1 → ±90°).
  if (spatialOn) az += (track.pan + lanePan) * 90;

  const amount = clamp(sp.intensity, 0, 1) * clamp(project.spatialAmount, 0, 1);
  az *= amount;
  el *= amount;
  if (project.style === '8D') el = 0;
  el = clamp(el, -89, 89);
  dist = clamp(dist, 0.3, 20);

  const { x, y, z } = polarToXYZ(az, el, dist);

  let pan: number;
  if (spatialOn) pan = 0;
  else if (sp.enabled) pan = clamp(track.pan + lanePan + x / Math.max(dist, 0.0001), -1, 1);
  else pan = clamp(track.pan + lanePan, -1, 1);

  return {
    az,
    el,
    dist,
    x,
    y,
    z,
    autoGain: dbToGain(laneDb),
    pan,
    airCutoff: spatialOn ? airCutoffFor(dist, sp.distanceCues) : AIR_OFF,
  };
}

export function projectDuration(project: Project): number {
  let d = 0;
  for (const t of project.tracks) d = Math.max(d, t.offset + t.duration);
  return d;
}

/** ¿Debe sonar la pista según mute/solo/activa? */
export function isAudible(project: Project, track: Track): boolean {
  if (!track.active || track.mute) return false;
  const anySolo = project.tracks.some((t) => t.solo && t.active);
  return anySolo ? track.solo : true;
}
