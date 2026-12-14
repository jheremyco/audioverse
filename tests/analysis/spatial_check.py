"""Verifica que el WAV exportado contiene realmente los movimientos espaciales.
Calcula, por ventanas de 0.5 s, la diferencia de nivel L/R (dB) en la banda de cada pista de prueba:
  voz 440 Hz (movimiento circular) · bajo 110 Hz (izquierda→derecha) · hats >3 kHz (keyframes de azimut)
Uso: python3 spatial_check.py export.wav
"""
import sys, wave
import numpy as np

w = wave.open(sys.argv[1])
sr, n, ch = w.getframerate(), w.getnframes(), w.getnchannels()
x = np.frombuffer(w.readframes(n), dtype=np.int16).reshape(-1, ch).astype(np.float64) / 32768
win = int(sr * 0.5)
bands = {'voz 440Hz': (400, 480), 'bajo 110Hz': (95, 125), 'hats >3k': (3500, 12000)}
print(f'{sr} Hz, {ch} canales, {n / sr:.2f} s')
print('t(s)  ' + '  '.join(f'{b:>12}' for b in bands) + '   (L-R en dB: + izquierda, - derecha)')
rows = []
for i in range(0, n - win, win):
    seg = x[i:i + win] * np.hanning(win)[:, None]
    F = np.abs(np.fft.rfft(seg, axis=0)) ** 2
    f = np.fft.rfftfreq(win, 1 / sr)
    r = []
    for lo, hi in bands.values():
        m = (f >= lo) & (f < hi)
        L, R = F[m, 0].sum() + 1e-12, F[m, 1].sum() + 1e-12
        r.append(10 * np.log10(L / R))
    rows.append(r)
    if (i // win) % 2 == 0:
        print(f'{i / sr:5.1f} ' + '  '.join(f'{v:12.1f}' for v in r))
rows = np.array(rows)
print('rango L-R (dB) por banda:', {b: round(float(rows[:, k].max() - rows[:, k].min()), 1) for k, b in enumerate(bands)})
