import type { EffectsSettings, MotionClip, SpatialSettings, Track } from '../types';
import { defaultEffects } from '../state/defaults';
import { uid } from '../util';

/**
 * Plantilla de pista: una configuración reutilizable (efectos y, opcionalmente,
 * posición espacial, movimientos y mezcla) que se aplica a una o varias pistas.
 */
export interface TrackTemplate {
  id: string;
  name: string;
  description?: string;
  builtin?: boolean;
  createdAt: number;
  effects: EffectsSettings;
  spatial?: SpatialSettings;
  /** inicio relativo al comienzo de la región de la pista */
  motions?: Omit<MotionClip, 'id'>[];
  mix?: { volume: number; pan: number };
}

const fx = (patch: (e: EffectsSettings) => void): EffectsSettings => {
  const e = defaultEffects();
  patch(e);
  return e;
};

export const BUILTIN_TEMPLATES: TrackTemplate[] = [
  {
    id: 'tpl_voice',
    name: 'Voz cálida y cercana',
    description: 'Limpia graves, da presencia, compresión suave y una sala pequeña.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.hpf = { on: true, freq: 90, q: 0.707 };
      e.eq = { on: true, low: -1.5, mid: 2, midFreq: 2800, high: 3 };
      e.comp = { on: true, threshold: -20, ratio: 3, attack: 0.008, release: 0.18, makeup: 0 };
      e.reverb = { on: true, decay: 1.2, preDelay: 0.02, damping: 0.6, mix: 0.15 };
    }),
  },
  {
    id: 'tpl_hall',
    name: 'Sala de conciertos',
    description: 'Reverb amplia que envuelve, ideal con movimientos lentos.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => (e.reverb = { on: true, decay: 3.5, preDelay: 0.035, damping: 0.55, mix: 0.35 })),
  },
  {
    id: 'tpl_cathedral',
    name: 'Catedral',
    description: 'Cola muy larga y oscura para pads, coros o efectos.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.reverb = { on: true, decay: 6.5, preDelay: 0.06, damping: 0.75, mix: 0.45 };
      e.hpf = { on: true, freq: 120, q: 0.707 };
    }),
  },
  {
    id: 'tpl_echo',
    name: 'Eco espacial',
    description: 'Repeticiones que se oscurecen + un poco de sala.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.delay = { on: true, mode: 'echo', time: 0.42, feedback: 0.45, mix: 0.3 };
      e.reverb = { on: true, decay: 2, preDelay: 0.02, damping: 0.6, mix: 0.2 };
    }),
  },
  {
    id: 'tpl_radio',
    name: 'Radio antigua',
    description: 'Banda estrecha y comprimida, efecto lo-fi.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.hpf = { on: true, freq: 450, q: 0.9 };
      e.lpf = { on: true, freq: 3500, q: 0.9 };
      e.comp = { on: true, threshold: -28, ratio: 6, attack: 0.005, release: 0.12, makeup: 2 };
    }),
  },
  {
    id: 'tpl_bass',
    name: 'Graves firmes',
    description: 'Para bajo o bombo: recorta subgraves inútiles y controla la dinámica.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.hpf = { on: true, freq: 32, q: 0.707 };
      e.eq = { on: true, low: 2, mid: -2, midFreq: 400, high: 0 };
      e.comp = { on: true, threshold: -18, ratio: 4, attack: 0.02, release: 0.25, makeup: 0 };
    }),
  },
  {
    id: 'tpl_air',
    name: 'Brillo y aire',
    description: 'Agudos abiertos para guitarras, hi-hats o sintetizadores.',
    builtin: true,
    createdAt: 0,
    effects: fx((e) => {
      e.hpf = { on: true, freq: 150, q: 0.707 };
      e.eq = { on: true, low: 0, mid: 0, midFreq: 1000, high: 4 };
    }),
  },
];

export function templateFromTrack(track: Track, name: string, opts: { spatial: boolean; motions: boolean; mix: boolean }): TrackTemplate {
  return {
    id: uid('tpl'),
    name,
    createdAt: Date.now(),
    effects: structuredClone(track.effects),
    spatial: opts.spatial ? structuredClone(track.spatial) : undefined,
    motions: opts.motions ? track.motions.map(({ id: _id, ...m }) => ({ ...structuredClone(m), start: m.start - track.offset })) : undefined,
    mix: opts.mix ? { volume: track.volume, pan: track.pan } : undefined,
  };
}

/** Aplica la plantilla sobre la pista (modifica el objeto recibido). */
export function applyTemplate(track: Track, tpl: TrackTemplate) {
  track.effects = structuredClone(tpl.effects);
  if (tpl.spatial) track.spatial = structuredClone(tpl.spatial);
  if (tpl.mix) {
    track.volume = tpl.mix.volume;
    track.pan = tpl.mix.pan;
  }
  if (tpl.motions) {
    track.motions = tpl.motions
      .filter((m) => m.start < track.duration)
      .map((m) => ({
        ...structuredClone(m),
        id: uid('m'),
        start: track.offset + Math.max(0, m.start),
        duration: Math.max(0.1, Math.min(m.duration, track.duration - Math.max(0, m.start))),
      }));
  }
}

export function templateSummary(t: TrackTemplate): string {
  const e = t.effects;
  const on = [
    e.hpf.on && 'pasa altos',
    e.lpf.on && 'pasa bajos',
    e.eq.on && 'EQ',
    e.comp.on && 'compresor',
    e.delay.on && (e.delay.mode === 'echo' ? 'eco' : 'delay'),
    e.reverb.on && 'reverb',
  ].filter(Boolean);
  const extra = [t.spatial && 'posición', t.motions?.length && `${t.motions.length} mov.`, t.mix && 'mezcla'].filter(Boolean);
  return [on.length ? on.join(', ') : 'sin efectos', ...extra].join(' · ');
}
