/** Codificador WAV PCM 16/24-bit (con dither TPDF en 16-bit) y float 32-bit. Puro, sin DOM. */
export function encodeWav(channels: Float32Array[], sampleRate: number, bitDepth: 16 | 24 | 32): ArrayBuffer {
  const nCh = channels.length;
  const len = channels[0].length;
  const bytes = bitDepth / 8;
  const isFloat = bitDepth === 32;
  const dataSize = len * nCh * bytes;
  const buf = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataSize, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, isFloat ? 3 : 1, true);
  v.setUint16(22, nCh, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * nCh * bytes, true);
  v.setUint16(32, nCh * bytes, true);
  v.setUint16(34, bitDepth, true);
  str(36, 'data');
  v.setUint32(40, dataSize, true);
  let o = 44;
  let seed = 22222;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < nCh; c++) {
      let s = channels[c][i];
      if (isFloat) {
        v.setFloat32(o, s, true);
      } else if (bitDepth === 16) {
        s = s * 32767 + (rnd() - rnd()); // TPDF dither de 1 LSB
        s = Math.max(-32768, Math.min(32767, Math.round(s)));
        v.setInt16(o, s, true);
      } else {
        s = Math.max(-8388608, Math.min(8388607, Math.round(s * 8388607)));
        v.setUint8(o, s & 0xff);
        v.setUint8(o + 1, (s >> 8) & 0xff);
        v.setUint8(o + 2, (s >> 16) & 0xff);
      }
      o += bytes;
    }
  }
  return buf;
}

export function peakOf(channels: Float32Array[]): number {
  let p = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    const a = Math.abs(ch[i]);
    if (a > p) p = a;
  }
  return p;
}

/** Normaliza al pico objetivo (dBFS). Devuelve la ganancia aplicada. */
export function normalize(channels: Float32Array[], targetDb: number): number {
  const p = peakOf(channels);
  if (p <= 0) return 1;
  const g = Math.pow(10, targetDb / 20) / p;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g;
  return g;
}

/** Recorta suavemente cualquier muestra fuera de [-1, 1] para no generar distorsión digital dura. */
export function safeClip(channels: Float32Array[]): number {
  let clipped = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) {
    if (ch[i] > 1) { ch[i] = 1; clipped++; }
    else if (ch[i] < -1) { ch[i] = -1; clipped++; }
  }
  return clipped;
}
