import { describe, expect, it } from 'vitest';
import { evalLane } from '../src/engine/automation';
import { evalMotion, combineMotions, makeParams } from '../src/engine/motion';
import { evalTrack, polarToXYZ, isAudible } from '../src/engine/evaluate';
import { encodeWav, normalize } from '../src/engine/wav';
import { makeProject, makeTrack } from '../src/state/defaults';
import type { MotionClip } from '../src/types';

const clip = (type: MotionClip['type'], start = 0, duration = 8, p = {}): MotionClip => ({ id: 'c', type, start, duration, params: makeParams(type, { smoothness: 0, ...p }), enabled: true });

describe('automatización', () => {
  const pts = [
    { id: 'a', t: 0, v: 0, curve: 'linear' as const },
    { id: 'b', t: 10, v: 100, curve: 'step' as const },
    { id: 'c', t: 20, v: 0, curve: 'smooth' as const },
    { id: 'd', t: 30, v: 100, curve: 'linear' as const },
  ];
  it('interpola lineal, escalón y suave', () => {
    expect(evalLane(pts, 5, 0)).toBeCloseTo(50);
    expect(evalLane(pts, 15, 0)).toBeCloseTo(100); // escalón mantiene
    expect(evalLane(pts, 25, 0)).toBeCloseTo(50); // coseno a mitad = 0.5
    expect(evalLane(pts, 22, 0)).toBeLessThan(20); // suave: arranque lento
    expect(evalLane(pts, -1, 7)).toBe(0);
    expect(evalLane(pts, 99, 7)).toBe(100);
    expect(evalLane([], 3, 7)).toBe(7);
  });
});

describe('movimientos', () => {
  it('circular da vueltas a la velocidad indicada', () => {
    const c = clip('circular', 0, 20, { speed: 0.25, startAngle: 0 });
    expect(evalMotion(c, 1)!.az).toBeCloseTo(90);
    expect(evalMotion(c, 4)!.az).toBeCloseTo(360);
  });
  it('giro 360 hace exactamente N vueltas', () => {
    const c = clip('rotate360', 0, 10, { repeat: 2 });
    expect(evalMotion(c, 10)!.az).toBeCloseTo(720);
  });
  it('izquierda→derecha recorre de -90 a 90', () => {
    const c = clip('leftRight', 0, 10);
    expect(evalMotion(c, 0)!.az).toBeCloseTo(-90);
    expect(evalMotion(c, 10)!.az).toBeCloseTo(90);
  });
  it('fuera del clip no hay movimiento', () => {
    expect(evalMotion(clip('circular', 5, 2), 1)).toBeNull();
  });
  it('acercamiento reduce la distancia', () => {
    const c = clip('approach', 0, 10);
    expect(evalMotion(c, 0)!.distMul).toBeGreaterThan(evalMotion(c, 10)!.distMul);
  });
  it('aleatorio es determinista por semilla', () => {
    const a = clip('random', 0, 10, { seed: 3 });
    expect(evalMotion(a, 4.2)!.az).toBe(evalMotion(a, 4.2)!.az);
  });
  it('8D: un solo movimiento activo y sin elevación; 16D combina', () => {
    const cs = [clip('circular', 0, 10, { speed: 0.25 }), clip('oscillation', 0, 10, { speed: 0.25, intensity: 1 })];
    const m8 = combineMotions(cs, 1, '8D');
    const m16 = combineMotions(cs, 1, '16D');
    expect(m16.az).toBeCloseTo(m8.az + 90, 0);
    const orb = [clip('orbital', 0, 10, { speed: 0.25, depth: 1 })];
    expect(combineMotions(orb, 1, '8D').el).toBe(0);
    expect(Math.abs(combineMotions(orb, 1, '16D').el)).toBeGreaterThan(10);
  });
});

describe('evaluación de pista', () => {
  it('coordenadas: frente = -z, derecha = +x, arriba = +y', () => {
    const f = polarToXYZ(0, 0, 2);
    expect(f.z).toBeCloseTo(-2);
    expect(polarToXYZ(90, 0, 1).x).toBeCloseTo(1);
    expect(polarToXYZ(0, 90, 1).y).toBeCloseTo(1);
  });
  it('keyframes de azimut mueven la fuente', () => {
    const p = makeProject('t', 'binaural', '16D', 48000);
    const t = makeTrack({ name: 'v', fileId: 'f', fileName: 'v.wav', duration: 30, index: 0 });
    t.lanes.azimuth.points = [
      { id: '1', t: 0, v: 0, curve: 'linear' },
      { id: '2', t: 5, v: -90, curve: 'linear' },
      { id: '3', t: 10, v: -180, curve: 'linear' },
    ];
    p.tracks.push(t);
    expect(evalTrack(p, t, 0).z).toBeLessThan(0); // delante
    expect(evalTrack(p, t, 5).x).toBeLessThan(-1); // izquierda
    expect(evalTrack(p, t, 10).z).toBeGreaterThan(1); // detrás
  });
  it('modo estéreo usa solo la componente lateral como paneo', () => {
    const p = makeProject('t', 'stereo', '16D', 48000);
    const t = makeTrack({ name: 'v', fileId: 'f', fileName: 'v.wav', duration: 30, index: 0 });
    t.spatial.azimuth = 90;
    p.tracks.push(t);
    expect(evalTrack(p, t, 0).pan).toBeCloseTo(1);
    t.spatial.azimuth = 180;
    expect(Math.abs(evalTrack(p, t, 0).pan)).toBeLessThan(1e-6);
  });
  it('solo/mute', () => {
    const p = makeProject('t', 'binaural', '16D', 48000);
    const a = makeTrack({ name: 'a', fileId: 'f', fileName: '', duration: 1, index: 0 });
    const b = makeTrack({ name: 'b', fileId: 'g', fileName: '', duration: 1, index: 1 });
    p.tracks.push(a, b);
    b.solo = true;
    expect(isAudible(p, a)).toBe(false);
    expect(isAudible(p, b)).toBe(true);
  });
});

describe('WAV', () => {
  it('genera cabecera y datos correctos en 16/24/32', () => {
    const L = new Float32Array([0, 0.5, -0.5, 1]);
    const R = new Float32Array([0, -1, 0.25, 0]);
    for (const bd of [16, 24, 32] as const) {
      const buf = encodeWav([L, R], 48000, bd);
      const v = new DataView(buf);
      expect(String.fromCharCode(v.getUint8(0), v.getUint8(1), v.getUint8(2), v.getUint8(3))).toBe('RIFF');
      expect(v.getUint32(24, true)).toBe(48000);
      expect(v.getUint16(34, true)).toBe(bd);
      expect(buf.byteLength).toBe(44 + 4 * 2 * (bd / 8));
    }
    const f = new DataView(encodeWav([L, R], 44100, 32));
    expect(f.getFloat32(44 + 8, true)).toBeCloseTo(0.5);
  });
  it('normaliza al pico objetivo', () => {
    const ch = [new Float32Array([0.1, -0.25])];
    normalize(ch, 0);
    expect(Math.max(...ch[0].map(Math.abs))).toBeCloseTo(1);
  });
});
