import { create } from 'zustand';
import type { AutoPoint, LaneParam, Project, ProjectSummary, RenderMode, SpatialStyle } from '../types';
import { db, summarize, collectGarbage } from '../storage/db';
import { makeProject } from './defaults';
import { getEngine } from '../engine/engine';
import { ensureLoaded } from '../engine/importer';

export type View = 'dashboard' | 'new' | 'studio' | 'library' | 'projects' | 'settings';

export interface Settings {
  renderMode: RenderMode;
  style: SpatialStyle;
  sampleRate: 44100 | 48000 | 96000;
  autosave: boolean;
  tutorialDone: boolean;
  userName: string;
}

const SETTINGS_KEY = 'audioverse.settings';
function loadSettings(): Settings {
  const def: Settings = { renderMode: 'binaural', style: '16D', sampleRate: 48000, autosave: true, tutorialDone: false, userName: '' };
  try {
    return { ...def, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return def;
  }
}

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'success';
  text: string;
}

export interface PointSel {
  trackId: string;
  lane: LaneParam;
  ids: string[];
}

interface State {
  view: View;
  settings: Settings;
  projects: ProjectSummary[];
  project: Project | null;
  past: Project[];
  future: Project[];
  lastCoalesce: { key: string; at: number } | null;
  saveState: 'saved' | 'dirty' | 'saving' | 'error';
  loading: string | null;
  selectedTrackId: string | null;
  selectedClipId: string | null;
  pointSel: PointSel | null;
  openLanes: Record<string, LaneParam | null>;
  clipboard: { lane: LaneParam; points: Omit<AutoPoint, 'id'>[] } | null;
  toasts: Toast[];
  bypass: boolean;
  showTutorial: boolean;
  exportOpen: boolean;

  setView: (v: View) => void;
  setSettings: (s: Partial<Settings>) => void;
  toast: (text: string, kind?: Toast['kind']) => void;
  dismissToast: (id: number) => void;
  refreshProjects: () => Promise<void>;
  createProject: (name: string) => Project;
  openProject: (id: string) => Promise<void>;
  closeProject: () => void;
  deleteProject: (id: string) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
  renameProject: (id: string, name: string) => Promise<void>;
  update: (fn: (p: Project) => void, opts?: { history?: boolean; coalesce?: string }) => void;
  undo: () => void;
  redo: () => void;
  save: () => Promise<void>;
  select: (patch: Partial<Pick<State, 'selectedTrackId' | 'selectedClipId' | 'pointSel'>>) => void;
  setOpenLane: (trackId: string, lane: LaneParam | null) => void;
  setClipboard: (c: State['clipboard']) => void;
  setBypass: (b: boolean) => void;
  setShowTutorial: (b: boolean) => void;
  setExportOpen: (b: boolean) => void;
}

const HISTORY_LIMIT = 150;
let toastId = 1;
let saveTimer: number | null = null;

export const useStore = create<State>((set, get) => ({
  view: 'dashboard',
  settings: loadSettings(),
  projects: [],
  project: null,
  past: [],
  future: [],
  lastCoalesce: null,
  saveState: 'saved',
  loading: null,
  selectedTrackId: null,
  selectedClipId: null,
  pointSel: null,
  openLanes: {},
  clipboard: null,
  toasts: [],
  bypass: false,
  showTutorial: !loadSettings().tutorialDone,
  exportOpen: false,

  setView: (view) => set({ view }),
  setSettings: (s) => {
    const settings = { ...get().settings, ...s };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    set({ settings });
  },
  toast: (text, kind = 'info') => {
    const id = toastId++;
    set({ toasts: [...get().toasts, { id, kind, text }] });
    window.setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4000);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  refreshProjects: async () => {
    const all = await db.allProjects();
    set({ projects: all.map(summarize).sort((a, b) => b.updatedAt - a.updatedAt) });
  },

  createProject: (name) => {
    const s = get().settings;
    const p = makeProject(name, s.renderMode, s.style, s.sampleRate);
    set({ project: p, past: [], future: [], selectedTrackId: null, selectedClipId: null, pointSel: null, openLanes: {}, saveState: 'dirty' });
    getEngine().setProject(p);
    void get().save();
    return p;
  },

  openProject: async (id) => {
    set({ loading: 'Abriendo proyecto…' });
    try {
      const p = await db.getProject(id);
      if (!p) throw new Error('El proyecto no existe.');
      const engine = getEngine();
      const ids = p.tracks.map((t) => t.fileId);
      engine.dropUnusedBuffers(new Set(ids));
      const missing = await ensureLoaded(ids, (d, n) => set({ loading: `Decodificando audio ${d}/${n}…` }));
      if (missing.length) get().toast(`${missing.length} archivo(s) de audio no se encontraron en el almacenamiento local.`, 'error');
      set({ project: p, past: [], future: [], selectedTrackId: p.tracks[0]?.id ?? null, selectedClipId: null, pointSel: null, openLanes: {}, view: 'studio', saveState: 'saved' });
      engine.setProject(p);
      engine.seek(0);
    } catch (e) {
      get().toast(e instanceof Error ? e.message : 'No se pudo abrir el proyecto.', 'error');
    } finally {
      set({ loading: null });
    }
  },

  closeProject: () => {
    const engine = getEngine();
    engine.stop();
    void get().save();
    engine.setProject(null);
    set({ project: null, past: [], future: [], view: 'dashboard' });
    void get().refreshProjects();
  },

  deleteProject: async (id) => {
    if (get().project?.id === id) {
      getEngine().setProject(null);
      set({ project: null });
    }
    await db.deleteProject(id);
    await collectGarbage();
    await get().refreshProjects();
  },

  duplicateProject: async (id) => {
    const p = await db.getProject(id);
    if (!p) return;
    const copy: Project = { ...structuredClone(p), id: 'p_' + Math.random().toString(36).slice(2, 10), name: p.name + ' (copia)', createdAt: Date.now(), updatedAt: Date.now() };
    await db.saveProject(copy);
    await get().refreshProjects();
  },

  renameProject: async (id, name) => {
    if (get().project?.id === id) {
      get().update((p) => void (p.name = name));
      await get().save();
    } else {
      const p = await db.getProject(id);
      if (!p) return;
      p.name = name;
      p.updatedAt = Date.now();
      await db.saveProject(p);
    }
    await get().refreshProjects();
  },

  update: (fn, opts = {}) => {
    const cur = get().project;
    if (!cur) return;
    const next = structuredClone(cur);
    fn(next);
    next.updatedAt = Date.now();
    const history = opts.history !== false;
    let past = get().past;
    let lastCoalesce = get().lastCoalesce;
    if (history) {
      const now = Date.now();
      const coalesced = opts.coalesce && lastCoalesce && lastCoalesce.key === opts.coalesce && now - lastCoalesce.at < 1500;
      if (!coalesced) past = [...past.slice(-HISTORY_LIMIT + 1), cur];
      lastCoalesce = opts.coalesce ? { key: opts.coalesce, at: now } : null;
    }
    set({ project: next, past, future: history ? [] : get().future, lastCoalesce, saveState: 'dirty' });
    getEngine().setProject(next);
    scheduleAutosave();
  },

  undo: () => {
    const { past, project, future } = get();
    if (!past.length || !project) return;
    const prev = past[past.length - 1];
    set({ project: prev, past: past.slice(0, -1), future: [project, ...future], lastCoalesce: null, saveState: 'dirty' });
    getEngine().setProject(prev);
    scheduleAutosave();
  },
  redo: () => {
    const { past, project, future } = get();
    if (!future.length || !project) return;
    const nxt = future[0];
    set({ project: nxt, past: [...past, project], future: future.slice(1), lastCoalesce: null, saveState: 'dirty' });
    getEngine().setProject(nxt);
    scheduleAutosave();
  },

  save: async () => {
    const p = get().project;
    if (!p) return;
    set({ saveState: 'saving' });
    try {
      await db.saveProject(p);
      if (get().project?.updatedAt === p.updatedAt) set({ saveState: 'saved' });
    } catch (e) {
      set({ saveState: 'error' });
      get().toast(e instanceof Error ? e.message : 'Error al guardar', 'error');
    }
  },

  select: (patch) => set(patch),
  setOpenLane: (trackId, lane) => set({ openLanes: { ...get().openLanes, [trackId]: lane } }),
  setClipboard: (clipboard) => set({ clipboard }),
  setBypass: (bypass) => {
    getEngine().setBypass(bypass);
    set({ bypass });
  },
  setShowTutorial: (b) => {
    set({ showTutorial: b });
    if (!b) get().setSettings({ tutorialDone: true });
  },
  setExportOpen: (exportOpen) => set({ exportOpen }),
}));

function scheduleAutosave() {
  if (!useStore.getState().settings.autosave) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void useStore.getState().save(), 1200);
}

export const selectedTrack = (s: State) => s.project?.tracks.find((t) => t.id === s.selectedTrackId) ?? null;
