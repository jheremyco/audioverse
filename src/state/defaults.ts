import type { EffectsSettings, Project, Track, RenderMode, SpatialStyle } from '../types';
import { uid, TRACK_COLORS } from '../util';

export function defaultEffects(): EffectsSettings {
  return {
    trim: 0,
    hpf: { on: false, freq: 80, q: 0.707 },
    lpf: { on: false, freq: 12000, q: 0.707 },
    eq: { on: false, low: 0, mid: 0, midFreq: 1000, high: 0 },
    comp: { on: false, threshold: -18, ratio: 3, attack: 0.01, release: 0.2, makeup: 0 },
    delay: { on: false, mode: 'delay', time: 0.375, feedback: 0.35, mix: 0.25 },
    reverb: { on: false, decay: 2.2, preDelay: 0.02, damping: 0.6, mix: 0.25 },
  };
}

export function makeTrack(opts: { name: string; fileId: string; fileName: string; duration: number; index: number }): Track {
  return {
    id: uid('t'),
    name: opts.name,
    color: TRACK_COLORS[opts.index % TRACK_COLORS.length],
    fileId: opts.fileId,
    fileName: opts.fileName,
    duration: opts.duration,
    offset: 0,
    volume: 0,
    pan: 0,
    mute: false,
    solo: false,
    active: true,
    spatial: { enabled: true, azimuth: 0, elevation: 0, distance: 1.5, intensity: 1, distanceCues: true },
    motions: [],
    lanes: {
      volume: { points: [] },
      pan: { points: [] },
      azimuth: { points: [] },
      elevation: { points: [] },
      distance: { points: [] },
    },
    effects: defaultEffects(),
  };
}

export function makeProject(name: string, renderMode: RenderMode, style: SpatialStyle, sampleRate: 44100 | 48000 | 96000): Project {
  const now = Date.now();
  return {
    id: uid('p'),
    name,
    createdAt: now,
    updatedAt: now,
    tracks: [],
    masterVolume: -3,
    limiter: true,
    renderMode,
    style,
    spatialAmount: 1,
    selection: null,
    exportSettings: {
      format: 'wav',
      sampleRate,
      bitDepth: 24,
      mp3Bitrate: 320,
      normalize: false,
      normalizeTarget: -1,
      range: 'all',
      fileName: name,
    },
  };
}
