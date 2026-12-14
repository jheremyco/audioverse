/**
 * Genera una respuesta al impulso estéreo para la reverb por convolución (algorítmica):
 * ruido decorrelado L/R con decaimiento exponencial (RT60 = decay) y amortiguación
 * progresiva de agudos (damping) mediante un filtro de un polo variable en el tiempo.
 */
export function generateImpulse(ctx: BaseAudioContext, decay: number, damping: number, seed = 1): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * Math.min(8, Math.max(0.2, decay))));
  const buf = ctx.createBuffer(2, len, sr);
  let s = seed * 9973 + 1;
  const rand = () => {
    // xorshift determinista para que tiempo real y exportación usen la misma IR
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
  const k = Math.log(1000) / (decay * sr); // -60 dB al final de "decay"
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-k * i);
      const prog = i / len;
      const a = Math.min(0.97, damping * prog * 0.95); // coef. de filtro creciente
      lp = lp * a + rand() * (1 - a);
      // fase temprana con algunas reflexiones discretas
      d[i] = lp * env;
    }
    // reflexiones tempranas
    for (let r = 0; r < 6; r++) {
      const pos = Math.floor(sr * (0.007 + r * 0.011 + ch * 0.003));
      if (pos < len) d[pos] += 0.5 * Math.pow(0.7, r) * (r % 2 ? -1 : 1);
    }
  }
  // normalización de energía para que el mix sea consistente al cambiar el tamaño
  let e = 0;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) e += d[i] * d[i];
  }
  const g = 1 / Math.sqrt(e / 2 + 1e-9) * 0.9;
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] *= g;
  }
  return buf;
}
