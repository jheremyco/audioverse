/// <reference lib="webworker" />
/** Calcula picos min/max de la forma de onda fuera del hilo principal. */
export interface PeaksRequest {
  id: string;
  channels: Float32Array[];
  samplesPerPeak: number;
}
export interface PeaksResult {
  id: string;
  min: Float32Array;
  max: Float32Array;
  samplesPerPeak: number;
}

self.onmessage = (e: MessageEvent<PeaksRequest>) => {
  const { id, channels, samplesPerPeak } = e.data;
  const len = channels[0].length;
  const n = Math.ceil(len / samplesPerPeak);
  const min = new Float32Array(n);
  const max = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    let lo = 1;
    let hi = -1;
    const s0 = b * samplesPerPeak;
    const s1 = Math.min(len, s0 + samplesPerPeak);
    for (const ch of channels) {
      for (let i = s0; i < s1; i++) {
        const v = ch[i];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    min[b] = lo;
    max[b] = hi;
  }
  (self as any).postMessage({ id, min, max, samplesPerPeak } as PeaksResult, [min.buffer, max.buffer]);
};
