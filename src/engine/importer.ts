import { db, type StoredFile } from '../storage/db';
import { getEngine } from './engine';
import type { PeaksResult } from '../workers/peaks.worker';
import { uid } from '../util';

export const ACCEPTED_EXT = ['wav', 'wave', 'mp3', 'flac', 'm4a', 'aac', 'mp4', 'ogg', 'oga', 'opus', 'webm'];
export const ACCEPT_ATTR = ACCEPTED_EXT.map((e) => '.' + e).join(',') + ',audio/*';
const MAX_SIZE = 1024 * 1024 * 1024; // 1 GB por archivo

export class ImportError extends Error {}

export function validateFile(f: File): string | null {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ACCEPTED_EXT.includes(ext) && !f.type.startsWith('audio/')) {
    return `"${f.name}": formato no compatible (.${ext}). Usa WAV, MP3, FLAC, AAC/M4A u OGG.`;
  }
  if (f.size === 0) return `"${f.name}": el archivo está vacío.`;
  if (f.size > MAX_SIZE) return `"${f.name}": supera el límite de 1 GB por archivo.`;
  return null;
}

function readWithProgress(blob: Blob, onProgress: (p: number) => void): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(new ImportError('No se pudo leer el archivo.'));
    r.readAsArrayBuffer(blob);
  });
}

async function decode(ctx: BaseAudioContext, data: ArrayBuffer, name: string): Promise<AudioBuffer> {
  try {
    return await ctx.decodeAudioData(data);
  } catch {
    const ext = name.split('.').pop()?.toLowerCase();
    const hint =
      ext === 'm4a' || ext === 'aac' || ext === 'mp4'
        ? ' Algunos navegadores (p. ej. Firefox en Linux) no decodifican AAC/M4A; prueba con Chrome/Edge o convierte a WAV/FLAC.'
        : ext === 'ogg' || ext === 'oga' || ext === 'opus'
          ? ' Safari antiguo no decodifica OGG; prueba con Chrome/Firefox o convierte a WAV/FLAC.'
          : ' El archivo puede estar dañado o usar un códec no soportado por este navegador.';
    throw new ImportError(`"${name}": el navegador no pudo decodificar el audio.${hint}`);
  }
}

// ── Caché de picos de forma de onda ──────────────────────────────
export interface Peaks {
  min: Float32Array;
  max: Float32Array;
  samplesPerPeak: number;
  sampleRate: number;
}
export const peaksCache = new Map<string, Peaks>();
const peakListeners = new Set<() => void>();
export function onPeaks(fn: () => void) {
  peakListeners.add(fn);
  return () => peakListeners.delete(fn);
}

let peaksWorker: Worker | null = null;
const pending = new Map<string, (r: PeaksResult) => void>();
function computePeaks(id: string, buf: AudioBuffer): Promise<void> {
  if (!peaksWorker) {
    peaksWorker = new Worker(new URL('../workers/peaks.worker.ts', import.meta.url), { type: 'module' });
    peaksWorker.onmessage = (e: MessageEvent<PeaksResult>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  }
  const channels: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c).slice());
  return new Promise((resolve) => {
    pending.set(id, (r) => {
      peaksCache.set(id, { min: r.min, max: r.max, samplesPerPeak: r.samplesPerPeak, sampleRate: buf.sampleRate });
      peakListeners.forEach((f) => f());
      resolve();
    });
    peaksWorker!.postMessage({ id, channels, samplesPerPeak: 128 }, channels.map((c) => c.buffer));
  });
}

export interface ImportedAudio {
  fileId: string;
  name: string;
  duration: number;
  channels: number;
  sampleRate: number;
}

/** Importa un archivo: lo guarda ORIGINAL en IndexedDB, lo decodifica y calcula su forma de onda. */
export async function importFile(file: File, onProgress: (stage: string, p: number) => void): Promise<ImportedAudio> {
  const err = validateFile(file);
  if (err) throw new ImportError(err);
  const data = await readWithProgress(file, (p) => onProgress('Leyendo', p * 0.5));
  onProgress('Decodificando', 0.55);
  const engine = getEngine();
  const buf = await decode(engine.ctx, data.slice(0), file.name);
  onProgress('Guardando original', 0.8);
  const fileId = uid('f');
  const stored: StoredFile = { id: fileId, name: file.name, type: file.type, size: file.size, blob: file, createdAt: Date.now() };
  await db.saveFile(stored);
  engine.setBuffer(fileId, buf);
  onProgress('Forma de onda', 0.9);
  await computePeaks(fileId, buf);
  onProgress('Listo', 1);
  return { fileId, name: file.name, duration: buf.duration, channels: buf.numberOfChannels, sampleRate: buf.sampleRate };
}

/** Carga (decodifica) los archivos de un proyecto guardado. */
export async function ensureLoaded(fileIds: string[], onProgress?: (done: number, total: number) => void) {
  const engine = getEngine();
  const missing: string[] = [];
  let done = 0;
  for (const id of fileIds) {
    if (!engine.buffers.has(id)) {
      const f = await db.getFile(id);
      if (!f) {
        missing.push(id);
      } else {
        const data = await f.blob.arrayBuffer();
        const buf = await decode(engine.ctx, data, f.name);
        engine.setBuffer(id, buf);
        if (!peaksCache.has(id)) void computePeaks(id, buf);
      }
    } else if (!peaksCache.has(id)) {
      void computePeaks(id, engine.buffers.get(id)!);
    }
    onProgress?.(++done, fileIds.length);
  }
  return missing;
}

/**
 * Decodifica los ORIGINALES directamente a la frecuencia de muestreo de exportación
 * (remuestreo de alta calidad del decodificador del navegador en lugar de interpolar en tiempo real).
 */
export async function decodeForExport(fileIds: string[], sampleRate: number): Promise<Map<string, AudioBuffer>> {
  const engine = getEngine();
  const out = new Map<string, AudioBuffer>();
  for (const id of new Set(fileIds)) {
    const cur = engine.buffers.get(id);
    if (cur && cur.sampleRate === sampleRate) {
      out.set(id, cur);
      continue;
    }
    const f = await db.getFile(id);
    if (!f) throw new ImportError('Falta un archivo original en el almacenamiento local.');
    const ctx = new OfflineAudioContext(2, 1, sampleRate);
    out.set(id, await decode(ctx, await f.blob.arrayBuffer(), f.name));
  }
  return out;
}
