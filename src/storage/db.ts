import type { Project, ProjectSummary } from '../types';
import type { Preset } from '../engine/presets';
import type { TrackTemplate } from '../engine/templates';
import { projectDuration } from '../engine/evaluate';

/**
 * Almacenamiento local en IndexedDB (no se envía nada a ningún servidor).
 * - projects: JSON del proyecto (pistas, automatizaciones, efectos, exportación…)
 * - files:    archivos de audio ORIGINALES tal cual se importaron (Blob), nunca se modifican
 * - presets:  presets de movimiento del usuario
 */
const DB_NAME = 'audioverse';
const DB_VERSION = 2; // v2: almacén de plantillas de pista

export interface StoredFile {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  createdAt: number;
}

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('presets')) db.createObjectStore('presets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('templates')) db.createObjectStore('templates', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const d = req.result;
      d.onversionchange = () => d.close(); // deja actualizar la base de datos a otra pestaña
      resolve(d);
    };
    req.onblocked = () => reject(new Error('Cierra las otras pestañas de AUDIOVERSE para actualizar el almacenamiento.'));
    req.onerror = () => reject(new Error('No se pudo abrir el almacenamiento local (IndexedDB). ¿Modo privado del navegador?'));
  });
  return dbp;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const s = t.objectStore(store);
        const r = fn(s);
        let result: T;
        if (r) r.onsuccess = () => (result = r.result);
        t.oncomplete = () => resolve(result);
        t.onerror = () => reject(t.error ?? new Error('Error de almacenamiento'));
        t.onabort = () =>
          reject(
            t.error?.name === 'QuotaExceededError'
              ? new Error('No hay espacio suficiente en el almacenamiento del navegador. Libera espacio eliminando proyectos.')
              : t.error ?? new Error('Operación de almacenamiento cancelada'),
          );
      }),
  );
}

export const db = {
  saveProject: (p: Project) => tx('projects', 'readwrite', (s) => s.put(p)),
  getProject: (id: string) => tx<Project | undefined>('projects', 'readonly', (s) => s.get(id)),
  deleteProject: (id: string) => tx('projects', 'readwrite', (s) => s.delete(id)),
  allProjects: () => tx<Project[]>('projects', 'readonly', (s) => s.getAll()),
  saveFile: (f: StoredFile) => tx('files', 'readwrite', (s) => s.put(f)),
  getFile: (id: string) => tx<StoredFile | undefined>('files', 'readonly', (s) => s.get(id)),
  deleteFile: (id: string) => tx('files', 'readwrite', (s) => s.delete(id)),
  allFileIds: () => tx<IDBValidKey[]>('files', 'readonly', (s) => s.getAllKeys()),
  savePreset: (p: Preset) => tx('presets', 'readwrite', (s) => s.put(p)),
  deletePreset: (id: string) => tx('presets', 'readwrite', (s) => s.delete(id)),
  allPresets: () => tx<Preset[]>('presets', 'readonly', (s) => s.getAll()),
  saveTemplate: (t: TrackTemplate) => tx('templates', 'readwrite', (s) => s.put(t)),
  deleteTemplate: (id: string) => tx('templates', 'readwrite', (s) => s.delete(id)),
  allTemplates: () => tx<TrackTemplate[]>('templates', 'readonly', (s) => s.getAll()),
};

export function summarize(p: Project): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
    duration: projectDuration(p),
    trackCount: p.tracks.length,
  };
}

/** Borra los archivos originales que ya no referencia ningún proyecto. */
export async function collectGarbage(): Promise<number> {
  const projects = await db.allProjects();
  const used = new Set(projects.flatMap((p) => p.tracks.map((t) => t.fileId)));
  const ids = await db.allFileIds();
  let n = 0;
  for (const id of ids) {
    if (!used.has(String(id))) {
      await db.deleteFile(String(id));
      n++;
    }
  }
  return n;
}

export async function storageInfo() {
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : false;
  return { usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted };
}

export async function requestPersistence() {
  if (navigator.storage?.persist) return navigator.storage.persist();
  return false;
}
