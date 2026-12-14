// Exportación 24-bit/96 kHz en modo binaural y 32-bit float en modo estéreo + restricciones del modo 8D.
// Uso: node tests/e2e/export-formats.mjs <dir-con-audio> <dir-salida> [url]
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [audioDir, outDir, url = 'http://localhost:4173'] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await b.newPage({ viewport: { width: 1600, height: 960 }, acceptDownloads: true });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
await page.getByRole('button', { name: 'Saltar' }).click();
await page.getByRole('button', { name: 'Crear nuevo proyecto' }).click();
await page.setInputFiles('[data-testid=file-input]', [path.join(audioDir, 'hats.mp3')]);
await page.waitForFunction(() => document.body.innerText.includes('1 pista(s) lista(s)') && !document.body.innerText.includes('importando'));
await page.locator('.seg button', { hasText: '8D' }).click();
await page.click('[data-testid=create-project]');
await page.waitForSelector('[data-testid=timeline]');
await page.locator('.insp-tabs button', { hasText: 'Movimiento' }).click();
const disabled = await page.locator('.motiongrid button:disabled').allInnerTexts();
console.log('8D: botones deshabilitados =', disabled.join(', '));
await page.locator('.motiongrid button', { hasText: 'Giro 360°' }).click();

const exportWith = async (rate, bits, name) => {
  await page.click('[data-testid=open-export]');
  await page.locator('.modal select').first().selectOption(String(rate));
  await page.locator('.modal select').nth(1).selectOption(String(bits));
  const t0 = Date.now();
  await page.click('[data-testid=run-export]');
  await page.waitForSelector('[data-testid=download]', { timeout: 180000 });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=download]')]);
  const f = path.join(outDir, name);
  await dl.saveAs(f);
  console.log(`${name}: ${(fs.statSync(f).size / 1e6).toFixed(2)} MB en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.locator('.modal button', { hasText: 'Cerrar' }).click();
};
await exportWith(96000, 24, 'binaural-96k-24.wav');
await page.locator('.insp-tabs button', { hasText: 'Proyecto' }).click();
await page.locator('label', { hasText: 'Paneo estéreo convencional' }).click();
await exportWith(48000, 32, 'stereo-48k-f32.wav');
console.log('errores:', errors.length ? errors : 'ninguno');
await b.close();
