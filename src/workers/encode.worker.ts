/// <reference lib="webworker" />
import { Mp3Encoder } from '@breezystack/lamejs';
import { encodeWav, normalize, peakOf, safeClip } from '../engine/wav';

export interface EncodeRequest {
  channels: Float32Array[];
  sampleRate: number;
  format: 'wav' | 'mp3';
  bitDepth: 16 | 24 | 32;
  mp3Bitrate: number;
  normalize: boolean;
  normalizeTarget: number;
}

export type EncodeMessage =
  | { type: 'progress'; value: number }
  | { type: 'done'; data: ArrayBuffer; mime: string; peakDb: number; gainDb: number; clipped: number }
  | { type: 'error'; message: string };

const post = (m: EncodeMessage, transfer: Transferable[] = []) => (self as any).postMessage(m, transfer);

function toInt16(f: Float32Array, from: number, to: number) {
  const out = new Int16Array(to - from);
  for (let i = from; i < to; i++) {
    const s = Math.max(-1, Math.min(1, f[i]));
    out[i - from] = s < 0 ? s * 32768 : s * 32767;
  }
  return out;
}

self.onmessage = (e: MessageEvent<EncodeRequest>) => {
  try {
    const r = e.data;
    let gain = 1;
    if (r.normalize) gain = normalize(r.channels, r.normalizeTarget);
    const peak = peakOf(r.channels);
    const clipped = r.format === 'wav' && r.bitDepth === 32 ? 0 : safeClip(r.channels);
    if (r.format === 'wav') {
      post({ type: 'progress', value: 0.5 });
      const data = encodeWav(r.channels, r.sampleRate, r.bitDepth);
      post({ type: 'done', data, mime: 'audio/wav', peakDb: 20 * Math.log10(peak || 1e-9), gainDb: 20 * Math.log10(gain), clipped }, [data]);
      return;
    }
    if (r.sampleRate !== 44100 && r.sampleRate !== 48000) throw new Error('MP3 solo admite 44.1 kHz o 48 kHz.');
    const enc = new Mp3Encoder(2, r.sampleRate, r.mp3Bitrate);
    const L = r.channels[0];
    const R = r.channels[1] ?? r.channels[0];
    const block = 1152 * 20;
    const parts: Uint8Array[] = [];
    for (let i = 0; i < L.length; i += block) {
      const end = Math.min(L.length, i + block);
      const mp3 = enc.encodeBuffer(toInt16(L, i, end), toInt16(R, i, end));
      if (mp3.length) parts.push(new Uint8Array(mp3));
      if ((i / block) % 20 === 0) post({ type: 'progress', value: i / L.length });
    }
    const tail = enc.flush();
    if (tail.length) parts.push(new Uint8Array(tail));
    const total = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    post({ type: 'done', data: out.buffer, mime: 'audio/mpeg', peakDb: 20 * Math.log10(peak || 1e-9), gainDb: 20 * Math.log10(gain), clipped }, [out.buffer]);
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
