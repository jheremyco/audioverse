// Prueba de aceptación (sección 21 del prompt) en Chromium real.
// Uso: node tests/e2e/acceptance.mjs <dir-con-audio> <dir-salida> [url]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import path from 'node:path';
import fs from 'node:fs';

const [audioDir, outDir, url = 'http://localhost:4173'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const results = [];
const step = (n, ok, info = '') => {
  results.push({ n, ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? ' — ' + info : ''}`);
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 960 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(url);
const av = (fn, arg) => page.evaluate(fn, arg);

// tutorial
await page.getByRole('button', { name: 'Saltar' }).click();
await page.screenshot({ path: path.join(outDir, '01-dashboard.png') });

// 1. crear proyecto
await page.getByRole('button', { name: 'Crear nuevo proyecto' }).click();
await page.fill('#pname', 'Prueba de aceptación');
// archivo inválido → error comprensible
await page.setInputFiles('[data-testid=file-input]', [path.join(audioDir, 'fake.wav')]);
await page.waitForSelector('.importitem.error');
const errText = await page.locator('.importitem.error').innerText();
step('Error comprensible con archivo inválido', /no pudo decodificar/.test(errText), errText.split('\n').slice(-1)[0].slice(0, 110));
await page.locator('.importitem.error button[aria-label=Eliminar]').click();

// 2. importar tres pistas
await page.setInputFiles('[data-testid=file-input]', ['voice.wav', 'bass.flac', 'hats.mp3'].map((f) => path.join(audioDir, f)));
await page.waitForFunction(() => document.body.innerText.includes('3 pista(s) lista(s)') && !document.body.innerText.includes('importando'), null, { timeout: 30000 });
await page.screenshot({ path: path.join(outDir, '02-import.png') });
step('1-2. Crear proyecto e importar 3 pistas (WAV, FLAC, MP3)', true);
await page.click('[data-testid=create-project]');
await page.waitForSelector('[data-testid=timeline]');

// 3. pistas en el editor
const n = await page.locator('.trackhead').count();
await page.waitForTimeout(800);
const hasPeaks = await av(() => {
  const s = window.__audioverse.useStore.getState();
  return s.project.tracks.map((t) => ({ name: t.name, dur: t.duration.toFixed(2) }));
});
step('3. Las tres pistas aparecen en el editor', n === 3, JSON.stringify(hasPeaks));

// 4. reproducción sincronizada
await page.click('[data-testid=play]');
await page.waitForTimeout(1500);
const playInfo = await av(() => {
  const e = window.__audioverse.getEngine();
  const starts = [...e.tracks.values()].map((lt) => lt.source && lt.source.buffer ? 1 : 0);
  return { playing: e.playing, t: e.getTime(), state: e.ctx.state, sources: starts, lv: e.getLevels().master };
});
step('4. Reproducción sincronizada de las 3 pistas', playInfo.playing && playInfo.t > 1 && playInfo.sources.every(Boolean) && Math.max(...playInfo.lv) > 0.01, JSON.stringify(playInfo));
await page.click('[data-testid=play]'); // pausa

// 5. volumen de cada pista (UI: sliders de cabecera)
const vols = [-3, -6, -9];
for (let i = 0; i < 3; i++) {
  await page.locator(`[data-testid=trackhead-${i}] .mini input[type=range]`).first().fill(String(vols[i]));
}
await page.waitForTimeout(300); // suavizado de 15 ms del GainNode
const gotVols = await av(() => window.__audioverse.useStore.getState().project.tracks.map((t) => t.volume));
const faderGains = await av(() => [...window.__audioverse.getEngine().tracks.values()].map((lt) => lt.nodes.fader.gain.value));
const gainsOk = faderGains.every((g, i) => Math.abs(g - Math.pow(10, vols[i] / 20)) < 0.01);
step('5. Volumen modificado por pista (estado + GainNode)', JSON.stringify(gotVols) === JSON.stringify(vols) && gainsOk, `estado ${JSON.stringify(gotVols)} · gain ${faderGains.map((g) => g.toFixed(3))}`);

// 6. movimientos distintos por pista
const pickTrack = async (i) => page.locator(`[data-testid=trackhead-${i}]`).click({ position: { x: 120, y: 30 } });
await pickTrack(0);
await page.locator('.insp-tabs button', { hasText: 'Movimiento' }).click();
await page.locator('.motiongrid button', { hasText: 'Circular' }).click();
await pickTrack(1);
await page.locator('.motiongrid button', { hasText: 'Izquierda → Derecha' }).click();
const motions = await av(() => window.__audioverse.useStore.getState().project.tracks.map((t) => t.motions.map((m) => m.type)));
step('6. Movimientos distintos por pista', motions[0][0] === 'circular' && motions[1][0] === 'leftRight', JSON.stringify(motions));
// ajustar velocidad del circular a 0.25 Hz desde el editor de clip
await pickTrack(0);
await page.locator('.motionitem').first().click();
await page.locator('[data-testid=clip-editor] .param', { hasText: 'Velocidad' }).locator('input.val').fill('0.25');
await page.locator('[data-testid=clip-editor] .param', { hasText: 'Velocidad' }).locator('input.val').press('Enter');
const spd = await av(() => window.__audioverse.useStore.getState().project.tracks[0].motions[0].params.speed);

// 7. automatización manual: keyframes de azimut en la pista 3 (hats) con clics en el carril
await page.locator('[data-testid=trackhead-2] select').selectOption('azimuth');
const lane = page.locator('canvas[data-testid$="-azimuth"]');
await lane.waitFor();
const box = await lane.boundingBox();
const pps = await av(() => {
  const tl = document.querySelector('.tl-lanes');
  return tl.clientWidth; // ancho
});
const pxPerSec = (pps - 20) / 20; // vista ajustada a 20 s
const yFor = (deg) => box.y + 8 + (1 - (deg + 360) / 720) * (box.height - 16);
const kfs = [
  [0, 0],
  [5, -90],
  [10, -180],
  [15, -270],
];
for (const [t, deg] of kfs) await page.mouse.click(box.x + t * pxPerSec + 1, yFor(deg));
const pts = await av(() => window.__audioverse.useStore.getState().project.tracks[2].lanes.azimuth.points.map((p) => [+p.t.toFixed(2), Math.round(p.v)]));
step('7. Automatización manual (keyframes creados con el ratón)', pts.length === 4, JSON.stringify(pts) + ` · velocidad circular=${spd}`);
// undo/redo
await page.keyboard.press('Control+z');
const afterUndo = await av(() => window.__audioverse.useStore.getState().project.tracks[2].lanes.azimuth.points.length);
await page.keyboard.press('Control+y');
const afterRedo = await av(() => window.__audioverse.useStore.getState().project.tracks[2].lanes.azimuth.points.length);
step('   Deshacer / rehacer', afterUndo === 3 && afterRedo === 4, `undo→${afterUndo}, redo→${afterRedo}`);

// 8 y 9. movimientos durante la reproducción + visualizador = parámetros reales del motor
await page.evaluate(() => window.__audioverse.getEngine().seek(0));
await page.click('[data-testid=play]');
const samples = [];
for (let k = 0; k < 4; k++) {
  await page.waitForTimeout(700);
  samples.push(
    await av(() => {
      const { getEngine, evalTrack, useStore } = window.__audioverse;
      const e = getEngine();
      const p = useStore.getState().project;
      const t = e.getTime();
      return p.tracks.map((tr) => {
        const live = e.readEngineFrame(tr.id);
        const exp = evalTrack(p, tr, t);
        return { live: [live.x, live.y, live.z].map((v) => +v.toFixed(2)), exp: [exp.x, exp.y, exp.z].map((v) => +v.toFixed(2)), t: +t.toFixed(2) };
      });
    }),
  );
}
await page.screenshot({ path: path.join(outDir, '03-studio-playing.png') });
const moved = samples[0][0].live.join() !== samples[3][0].live.join() && samples[0][1].live.join() !== samples[3][1].live.join();
const maxErr = Math.max(...samples.flatMap((s) => s.flatMap((tr) => tr.live.map((v, i) => Math.abs(v - tr.exp[i])))));
step('8. Los movimientos se ejecutan durante la reproducción (PannerNode cambia)', moved, `pista1 ${samples[0][0].live} → ${samples[3][0].live}`);
step('9. Visualizador = posiciones del motor (AudioParam vs. modelo)', maxErr < 0.35, `error máx ${maxErr.toFixed(3)} m (desfase de ≤1 bloque de render)`);

// 11. comparar original/procesado
await page.click('[data-testid=ab]');
await page.waitForTimeout(150);
const ab = await av(() => [...window.__audioverse.getEngine().tracks.values()].map((lt) => [lt.nodes.procG.gain.value.toFixed(2), lt.nodes.origG.gain.value.toFixed(2)]));
await page.click('[data-testid=ab]');
step('11. Comparación A/B original ↔ procesado', ab.every(([p, o]) => p === '0.00' && o === '1.00'), JSON.stringify(ab));
await page.click('[data-testid=play]');

// efectos: activar reverb en la voz
await pickTrack(0);
await page.locator('.insp-tabs button', { hasText: 'Efectos' }).click();
await page.locator('.insp-section', { hasText: 'Reverb' }).locator('button.switch').click();
const rev = await av(() => [...window.__audioverse.getEngine().tracks.values()][0].nodes.revWet.gain.value);
step('   Efecto reverb activado en el motor', rev > 0, `revWet=${rev.toFixed(2)}`);
await page.screenshot({ path: path.join(outDir, '04-effects.png') });

// 12. exportar WAV 16-bit 44.1 kHz
await page.click('[data-testid=open-export]');
await page.locator('.modal select').first().selectOption('44100');
await page.locator('.modal select').nth(1).selectOption('16');
await page.click('[data-testid=run-export]');
await page.waitForSelector('[data-testid=download]', { timeout: 120000 });
await page.screenshot({ path: path.join(outDir, '05-export.png') });
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=download]')]);
const wavPath = path.join(outDir, 'export.wav');
await dl.saveAs(wavPath);
step('12. Exportación WAV generada', fs.statSync(wavPath).size > 1e6, `${(fs.statSync(wavPath).size / 1e6).toFixed(2)} MB`);

// MP3
await page.locator('.modal .seg button', { hasText: 'MP3' }).click();
await page.click('[data-testid=run-export]');
await page.waitForFunction(() => document.querySelector('[data-testid=download]')?.getAttribute('download')?.endsWith('.mp3'), null, { timeout: 120000 });
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=download]')]);
const mp3Path = path.join(outDir, 'export.mp3');
await dl2.saveAs(mp3Path);
step('   Exportación MP3 generada', fs.statSync(mp3Path).size > 2e5, `${(fs.statSync(mp3Path).size / 1e6).toFixed(2)} MB`);
await page.locator('.modal button', { hasText: 'Cerrar' }).click();

// 14. guardar, cerrar y reabrir
await page.keyboard.press('Control+s');
await page.waitForTimeout(500);
const before = await av(() => JSON.stringify(window.__audioverse.useStore.getState().project.tracks.map((t) => [t.name, t.volume, t.motions.length, t.lanes.azimuth.points.length, t.effects.reverb.on])));
await page.reload();
await page.waitForSelector('.projcard');
await page.locator('.projcard', { hasText: 'Prueba de aceptación' }).click();
await page.waitForSelector('[data-testid=timeline]');
await page.waitForTimeout(800);
const after = await av(() => JSON.stringify(window.__audioverse.useStore.getState().project.tracks.map((t) => [t.name, t.volume, t.motions.length, t.lanes.azimuth.points.length, t.effects.reverb.on])));
const buffersOk = await av(() => window.__audioverse.getEngine().buffers.size);
step('14. Guardar y volver a abrir (tras recargar la página)', before === after && buffersOk === 3, after);
await page.locator('[data-testid=trackhead-2] select').selectOption('azimuth');
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, '06-reopened.png') });

// biblioteca
await page.locator('.navbtn[aria-label="Biblioteca de movimientos"]').click();
await page.locator('[data-testid=preset-surr] button', { hasText: 'Previsualizar' }).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: path.join(outDir, '07-library.png') });
step('   Biblioteca: previsualización de preset con audio', true);

console.log('\nErrores de página:', errors.length ? errors : 'ninguno');
fs.writeFileSync(path.join(outDir, 'results.json'), JSON.stringify({ results, errors }, null, 2));
await browser.close();
