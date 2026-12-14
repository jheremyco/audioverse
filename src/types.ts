// ─────────────────────────────────────────────────────────────
// AUDIOVERSE — modelo de datos del proyecto (serializable a JSON)
// ─────────────────────────────────────────────────────────────

/** Tipo de curva del segmento que va desde un punto hasta el siguiente. */
export type CurveType = 'linear' | 'smooth' | 'easeIn' | 'easeOut' | 'step';

export interface AutoPoint {
  id: string;
  t: number; // segundos (tiempo de canción)
  v: number; // valor en unidades del parámetro
  curve: CurveType;
}

/** Parámetros automatizables por pista. */
export type LaneParam = 'volume' | 'pan' | 'azimuth' | 'elevation' | 'distance';

export interface AutomationLane {
  points: AutoPoint[];
}

/** Tipos de movimiento procedural (el nº 16, "personalizado", se construye con keyframes de azimut/elevación/distancia). */
export type MotionType =
  | 'leftRight'
  | 'rightLeft'
  | 'circular'
  | 'orbital'
  | 'rotate360'
  | 'frontBack'
  | 'backFront'
  | 'topDown'
  | 'bottomUp'
  | 'diagonal'
  | 'oscillation'
  | 'approach'
  | 'recede'
  | 'envelop'
  | 'random';

export interface MotionParams {
  speed: number; // ciclos por segundo (Hz) para movimientos periódicos
  intensity: number; // 0..1 amplitud del movimiento
  direction: 1 | -1; // 1 = horario / derecha, -1 = antihorario / izquierda
  depth: number; // 0..1 amplitud de elevación
  distance: number; // multiplicador de distancia percibida (0.3..4)
  smoothness: number; // 0..1 suavizado de bordes y de la curva
  repeat: number; // repeticiones dentro del clip (movimientos de barrido)
  startAngle: number; // grados (punto inicial)
  endAngle: number; // grados (punto final)
  seed: number; // semilla para el aleatorio controlado
}

/** Bloque de movimiento colocado en la línea de tiempo de una pista. */
export interface MotionClip {
  id: string;
  type: MotionType;
  start: number; // segundos
  duration: number; // segundos
  params: MotionParams;
  enabled: boolean;
}

export interface SpatialSettings {
  enabled: boolean; // si es false la pista no pasa por el espacializador (solo paneo estéreo)
  azimuth: number; // posición base (grados) 0 = frente, 90 = derecha, 180 = detrás, -90 = izquierda
  elevation: number; // grados, -90..90
  distance: number; // metros, 0.3..10
  intensity: number; // 0..1 escala angular del movimiento (control de intensidad espacial)
  distanceCues: boolean; // filtro de absorción del aire + atenuación por distancia
}

export interface EffectsSettings {
  trim: number; // dB de ganancia de entrada
  hpf: { on: boolean; freq: number; q: number };
  lpf: { on: boolean; freq: number; q: number };
  eq: { on: boolean; low: number; mid: number; midFreq: number; high: number };
  comp: { on: boolean; threshold: number; ratio: number; attack: number; release: number; makeup: number };
  delay: { on: boolean; mode: 'delay' | 'echo'; time: number; feedback: number; mix: number };
  reverb: { on: boolean; decay: number; preDelay: number; damping: number; mix: number };
}

export interface Track {
  id: string;
  name: string;
  color: string;
  fileId: string; // referencia al archivo original almacenado en IndexedDB
  fileName: string;
  duration: number; // duración del audio decodificado (s)
  offset: number; // posición de inicio en la línea de tiempo (s)
  volume: number; // dB del fader
  pan: number; // -1..1
  mute: boolean;
  solo: boolean;
  active: boolean; // activación/desactivación (desactivada = no se reproduce ni exporta)
  spatial: SpatialSettings;
  motions: MotionClip[];
  lanes: Record<LaneParam, AutomationLane>;
  effects: EffectsSettings;
}

/** stereo = paneo convencional, spatial3d = PannerNode equal-power 3D, binaural = PannerNode HRTF */
export type RenderMode = 'stereo' | 'spatial3d' | 'binaural';
export type SpatialStyle = '8D' | '16D';

export interface ExportSettings {
  format: 'wav' | 'mp3';
  sampleRate: 44100 | 48000 | 96000;
  bitDepth: 16 | 24 | 32;
  mp3Bitrate: 128 | 192 | 256 | 320;
  normalize: boolean;
  normalizeTarget: number; // dBFS pico
  range: 'all' | 'selection';
  fileName: string;
}

export interface Project {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: Track[];
  masterVolume: number; // dB
  limiter: boolean;
  renderMode: RenderMode;
  style: SpatialStyle;
  spatialAmount: number; // 0..1 intensidad espacial global
  exportSettings: ExportSettings;
  selection: { start: number; end: number } | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  duration: number;
  trackCount: number;
}
