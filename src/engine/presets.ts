import type { MotionParams, MotionType } from '../types';

export interface PresetClip {
  type: MotionType;
  params?: Partial<MotionParams>;
  relStart?: number; // 0..1 dentro del rango de aplicación
  relDur?: number; // 0..1
}

export interface Preset {
  id: string;
  name: string;
  category: string;
  description: string;
  clips: PresetClip[];
  /** Trayectoria por keyframes (azimut, elevación, distancia) en tiempo relativo 0..1 */
  keyframes?: { u: number; az: number; el: number; dist: number }[];
  custom?: boolean;
}

export const CATEGORIES = ['Básicos', 'Circulares', 'Tridimensionales', 'Envolventes', 'Avanzados', 'Mis presets'];

export const BUILTIN_PRESETS: Preset[] = [
  // Básicos
  { id: 'lr', name: 'Left to Right', category: 'Básicos', description: 'Barrido de izquierda a derecha.', clips: [{ type: 'leftRight' }] },
  { id: 'rl', name: 'Right to Left', category: 'Básicos', description: 'Barrido de derecha a izquierda.', clips: [{ type: 'rightLeft' }] },
  { id: 'cl', name: 'Center to Left', category: 'Básicos', description: 'Del centro hacia la izquierda.', clips: [{ type: 'leftRight', params: { startAngle: 0, endAngle: -90, smoothness: 0.2 } }] },
  { id: 'cr', name: 'Center to Right', category: 'Básicos', description: 'Del centro hacia la derecha.', clips: [{ type: 'leftRight', params: { startAngle: 0, endAngle: 90, smoothness: 0.2 } }] },
  // Circulares
  { id: 'r360', name: '360° Rotation', category: 'Circulares', description: 'Una vuelta completa exacta.', clips: [{ type: 'rotate360', params: { repeat: 1 } }] },
  { id: 'slow', name: 'Slow Orbit', category: 'Circulares', description: 'Órbita lenta y elegante (8 s por vuelta).', clips: [{ type: 'orbital', params: { speed: 0.125, depth: 0.3, intensity: 0.3 } }] },
  { id: 'fast', name: 'Fast Orbit', category: 'Circulares', description: 'Órbita rápida (1 vuelta/s).', clips: [{ type: 'orbital', params: { speed: 1, depth: 0.4, intensity: 0.4 } }] },
  { id: 'circ', name: 'Circular Motion', category: 'Circulares', description: 'El clásico movimiento 8D horizontal.', clips: [{ type: 'circular', params: { speed: 0.2 } }] },
  // 3D
  { id: 'fb', name: 'Front to Back', category: 'Tridimensionales', description: 'Del frente a la espalda.', clips: [{ type: 'frontBack' }] },
  { id: 'bf', name: 'Back to Front', category: 'Tridimensionales', description: 'De la espalda al frente.', clips: [{ type: 'backFront' }] },
  { id: 'vert', name: 'Vertical Movement', category: 'Tridimensionales', description: 'Sube y baja sobre la cabeza.', clips: [{ type: 'bottomUp', params: { repeat: 4 } }] },
  { id: 'diag', name: 'Diagonal Movement', category: 'Tridimensionales', description: 'Diagonal abajo-izquierda → arriba-derecha.', clips: [{ type: 'diagonal', params: { repeat: 2 } }] },
  // Envolventes
  { id: 'surr', name: 'Surround Experience', category: 'Envolventes', description: 'Rodea completamente al oyente con altura variable.', clips: [{ type: 'envelop', params: { speed: 0.12 } }] },
  {
    id: 'head',
    name: 'Head Rotation',
    category: 'Envolventes',
    description: 'Simula que la cabeza gira lentamente hacia un lado y vuelve.',
    clips: [{ type: 'oscillation', params: { speed: 0.08, intensity: 0.9 } }],
  },
  {
    id: 'sweep',
    name: 'Spatial Sweep',
    category: 'Envolventes',
    description: 'Barrido amplio de lado a lado con elevación.',
    clips: [
      { type: 'leftRight', params: { repeat: 3, smoothness: 0.8 } },
      { type: 'bottomUp', params: { repeat: 3, intensity: 0.5 } },
    ],
  },
  {
    id: 'imm',
    name: 'Immersive Motion',
    category: 'Envolventes',
    description: 'Órbita + acercamiento/alejamiento progresivo.',
    clips: [
      { type: 'orbital', params: { speed: 0.15, depth: 0.5 } },
      { type: 'approach', params: { intensity: 0.5 }, relStart: 0, relDur: 0.5 },
      { type: 'recede', params: { intensity: 0.5 }, relStart: 0.5, relDur: 0.5 },
    ],
  },
  // Avanzados
  {
    id: 'dyn',
    name: 'Dynamic Orbit',
    category: 'Avanzados',
    description: 'Órbita que acelera en la segunda mitad.',
    clips: [
      { type: 'orbital', params: { speed: 0.12, depth: 0.5, intensity: 0.6 }, relStart: 0, relDur: 0.5 },
      { type: 'orbital', params: { speed: 0.45, depth: 0.7, intensity: 0.6 }, relStart: 0.5, relDur: 0.5 },
    ],
  },
  { id: 'rnd', name: 'Random Spatial Motion', category: 'Avanzados', description: 'Trayectoria aleatoria suave y reproducible.', clips: [{ type: 'random', params: { speed: 0.35 } }] },
  {
    id: 'multi',
    name: 'Multi-Directional Movement',
    category: 'Avanzados',
    description: 'Combinación de giro, vaivén vertical y oscilación de distancia.',
    clips: [
      { type: 'circular', params: { speed: 0.1 } },
      { type: 'topDown', params: { repeat: 6, intensity: 0.6 } },
      { type: 'approach', params: { repeat: 4, intensity: 0.4 } },
    ],
  },
  {
    id: 'customtraj',
    name: 'Custom Trajectory',
    category: 'Avanzados',
    description: 'Crea keyframes editables: centro → izquierda → detrás → derecha → centro.',
    clips: [],
    keyframes: [
      { u: 0, az: 0, el: 0, dist: 1.5 },
      { u: 0.25, az: -90, el: 0, dist: 1.5 },
      { u: 0.5, az: -180, el: 20, dist: 2 },
      { u: 0.75, az: -270, el: 0, dist: 1.5 },
      { u: 1, az: -360, el: 0, dist: 1.5 },
    ],
  },
];
