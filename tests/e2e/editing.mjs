// Prueba e2e: scroll con carriles abiertos, selección de otras pistas, plantillas de usuario
// y editor de trayectoria. Uso: node tests/e2e/editing.mjs [desktop|mobile] [carpeta-audio]
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const mode = process.argv[2] || 'desktop';
const AUDIO = process.argv[3] || './test-audio';
const OUT = process.env.SHOTS || '.';
const URL = process.env.URL || 'http://localhost:4173';
let fails = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; };

const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const ctx = mode === 'mobile' ? await b.newContext({ ...devices['Pixel 7'] }) : await b.newContext({ viewport: { width: 1366, height: 700 } });
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(URL);
await p.getByRole('button', { name: 'Saltar' }).click();
await p.evaluate(() => window.__audioverse.useStore.getState().setView('new'));
const files = ['voice.wav', 'bass.flac', 'hats.mp3', 'voice.wav', 'bass.flac', 'hats.mp3'].map((f) => `${AUDIO}/${f}`);
await p.setInputFiles('[data-testid=file-input]', files);
await p.waitForFunction(() => document.body.innerText.includes('6 pista(s) lista(s)') && !document.body.innerText.includes('importando'), null, { timeout: 30000 });
await p.click('[data-testid=create-project]');
await p.waitForSelector('[data-testid=timeline]');
const st = (f) => p.evaluate(f);
const selIdx = () => st(() => { const s = window.__audioverse.useStore.getState(); return s.project.tracks.findIndex((t) => t.id === s.selectedTrackId); });

// 1) abrir carriles de automatización en 3 pistas: la lista debe poder desplazarse y la última pista seleccionarse
for (const i of [0, 1, 2]) await p.locator(`[data-testid=trackhead-${i}] select`).selectOption('azimuth');
const sv = p.locator('.tl-scrollv');
const dims = await sv.evaluate((e) => ({ sh: e.scrollHeight, ch: e.clientHeight }));
check(dims.sh > dims.ch, `la lista de pistas desborda y es desplazable (${dims.sh} > ${dims.ch})`);
await sv.evaluate((e) => (e.scrollTop = e.scrollHeight));
await p.waitForTimeout(200);
check((await sv.evaluate((e) => e.scrollTop)) > 0, 'scroll vertical funciona con carriles abiertos');
await p.locator('[data-testid=trackhead-5]').locator('input[aria-label="Nombre de la pista"]').click();
check((await selIdx()) === 5, 'se puede seleccionar la última pista con carriles abiertos');
if (mode === 'desktop') {
  await sv.evaluate((e) => (e.scrollTop = 0));
  await sv.hover();
  await p.mouse.wheel(0, 500);
  await p.waitForTimeout(300);
  check((await sv.evaluate((e) => e.scrollTop)) > 0, 'la rueda del ratón desplaza la lista');
}
await p.screenshot({ path: `${OUT}/e-${mode}-1-lanes.png` });

// 2) abrir el inspector (en móvil: pestaña «Ajustes de pista»)
if (mode === 'mobile') await p.locator('.mtabs button', { hasText: 'Ajustes de pista' }).click();
const insp = p.locator('[data-testid=inspector]');
check(await insp.isVisible(), 'inspector visible');

// 3) plantillas: crear desde la pista 5 y aplicar a la pista 0
await st(() => { const s = window.__audioverse.useStore.getState(); s.update((pr) => { const t = pr.tracks[5]; t.effects.reverb.on = true; t.effects.reverb.mix = 0.42; t.effects.delay.on = true; }); });
await p.click('[data-testid=tab-fx]');
await p.click('[data-testid=new-template]');
await p.fill('input[aria-label="Nombre de la plantilla"]', 'Mi plantilla test');
await p.click('[data-testid=save-template]');
await p.waitForSelector('[data-testid="tpl-Mi plantilla test"]');
check(true, 'plantilla de usuario guardada y listada');
await st(() => { const s = window.__audioverse.useStore.getState(); s.select({ selectedTrackId: s.project.tracks[0].id }); });
await p.locator('[data-testid="tpl-Mi plantilla test"] button', { hasText: 'Aplicar' }).click();
await p.waitForTimeout(200);
const fx0 = await st(() => window.__audioverse.useStore.getState().project.tracks[0].effects);
check(fx0.reverb.on && Math.abs(fx0.reverb.mix - 0.42) < 1e-6 && fx0.delay.on, 'plantilla aplicada a otra pista (reverb 0.42 + delay)');
// persiste en IndexedDB tras recargar la sección
await p.click('[data-testid=tab-track]');
await p.click('[data-testid=tab-fx]');
await p.waitForSelector('[data-testid="tpl-Mi plantilla test"]', { timeout: 3000 }).then(() => check(true, 'plantilla persiste'), () => check(false, 'plantilla persiste'));
await p.screenshot({ path: `${OUT}/e-${mode}-2-templates.png` });

// 4) trayectoria: seek + arrastrar en el pad crea keyframes de azimut/elevación/distancia
await p.click('[data-testid=tab-traj]');
const pad = p.locator('[data-testid=traj-pad]');
await pad.scrollIntoViewIfNeeded();
const box = await pad.boundingBox();
await st(() => window.__audioverse.getEngine().seek(4));
// arrastrar hacia la derecha del oyente
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20);
await p.mouse.down();
await p.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2, { steps: 6 });
await p.mouse.up();
await p.waitForTimeout(150);
let tr = await st(() => window.__audioverse.useStore.getState().project.tracks[0]);
const az = tr.lanes.azimuth.points;
check(az.length === 2 && az[0].t === 0 && Math.abs(az[1].t - 4) < 0.01 && Math.abs(az[1].v - 90) < 3, `keyframe inicial + keyframe a 4 s en la derecha (${JSON.stringify(az.map((x) => [x.t, x.v]))})`);
check(tr.lanes.distance.points.length === 2 && tr.lanes.elevation.points.length === 2, 'distancia y elevación tienen keyframes en los mismos instantes');
// botón de dirección en otro instante
await st(() => window.__audioverse.getEngine().seek(8));
await p.locator('.dirgrid button', { hasText: 'Atrás-izq' }).click();
tr = await st(() => window.__audioverse.useStore.getState().project.tracks[0]);
const last = tr.lanes.azimuth.points.at(-1);
check(Math.abs(last.t - 8) < 0.01 && Math.abs(last.v - 225) < 0.5, `«Atrás-izq» por el camino corto desde 90° → 225° (${last.v})`);
// el motor reproduce la posición: en t=4 la fuente debe estar a la derecha (x>0)
const fr = await st(() => { const s = window.__audioverse.useStore.getState(); return window.__audioverse.evalTrack(s.project, s.project.tracks[0], 4); });
check(fr && fr.x > 0.5, `evalTrack en t=4 coloca la fuente a la derecha (x=${fr && fr.x.toFixed(2)})`);
// editar keyframe existente: el mismo instante no duplica
await st(() => window.__audioverse.getEngine().seek(8.03));
await p.locator('button', { hasText: 'Más lejos' }).click();
tr = await st(() => window.__audioverse.useStore.getState().project.tracks[0]);
check(tr.lanes.azimuth.points.length === 3, 'editar cerca de un keyframe no crea uno nuevo');
const rows = await p.locator('.kfrow').count();
check(rows === 3, `lista de keyframes muestra 3 filas (${rows})`);
await p.locator('.kfrow').first().click();
check(Math.abs((await st(() => window.__audioverse.getEngine().getTime())) - 0) < 0.01, 'clic en una fila mueve el cursor a ese keyframe');
await p.screenshot({ path: `${OUT}/e-${mode}-3-traj.png`, fullPage: false });
// deshacer elimina el último cambio
await st(() => window.__audioverse.useStore.getState().undo());
tr = await st(() => window.__audioverse.useStore.getState().project.tracks[0]);
check(tr.lanes.distance.points.at(-1).v < 5, 'deshacer revierte «Más lejos»');

check(errors.length === 0, `sin errores de página ${errors.join(' | ')}`);
await b.close();
console.log(fails ? `${fails} FALLOS` : 'TODO OK');
process.exit(fails ? 1 : 0);
