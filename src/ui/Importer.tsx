import { useRef, useState } from 'react';
import { ACCEPT_ATTR, importFile, validateFile, type ImportedAudio } from '../engine/importer';
import { db } from '../storage/db';
import { fmtTime, niceName, TRACK_COLORS, uid } from '../util';
import { Icon } from './common';

export interface ImportItem {
  key: string;
  file: File;
  name: string;
  color: string;
  status: 'queued' | 'loading' | 'done' | 'error';
  progress: number;
  stage: string;
  error?: string;
  result?: ImportedAudio;
}

/** Zona de importación reutilizable: arrastrar/soltar, selección múltiple, progreso, renombrar, colores y orden. */
export function Importer({ items, setItems, colorOffset = 0 }: { items: ImportItem[]; setItems: (fn: (prev: ImportItem[]) => ImportItem[]) => void; colorOffset?: number }) {
  const [over, setOver] = useState(false);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const patch = (key: string, p: Partial<ImportItem>) => setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...p } : it)));

  const addFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    const fresh: ImportItem[] = [];
    list.forEach((file, i) => {
      const err = validateFile(file);
      fresh.push({
        key: uid('i'),
        file,
        name: niceName(file.name),
        color: TRACK_COLORS[(colorOffset + items.length + i) % TRACK_COLORS.length],
        status: err ? 'error' : 'queued',
        progress: 0,
        stage: err ? 'Error' : 'En cola',
        error: err ?? undefined,
      });
    });
    setItems((prev) => [...prev, ...fresh]);
    // importación secuencial para no saturar memoria/CPU
    for (const it of fresh) {
      if (it.status === 'error') continue;
      queue.current = queue.current.then(async () => {
        patch(it.key, { status: 'loading', stage: 'Leyendo' });
        try {
          const result = await importFile(it.file, (stage, progress) => patch(it.key, { stage, progress }));
          patch(it.key, { status: 'done', result, progress: 1, stage: 'Listo' });
        } catch (e) {
          patch(it.key, { status: 'error', error: e instanceof Error ? e.message : String(e), stage: 'Error' });
        }
      });
    }
  };

  const remove = (it: ImportItem) => {
    if (it.result) void db.deleteFile(it.result.fileId);
    setItems((prev) => prev.filter((x) => x.key !== it.key));
  };

  const move = (key: string, dir: -1 | 1) =>
    setItems((prev) => {
      const i = prev.findIndex((x) => x.key === key);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const n = [...prev];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const dropOn = (target: string) => {
    if (!dragKey || dragKey === target) return;
    setItems((prev) => {
      const from = prev.findIndex((x) => x.key === dragKey);
      const n = [...prev];
      const [m] = n.splice(from, 1);
      const to = n.findIndex((x) => x.key === target);
      n.splice(to, 0, m);
      return n;
    });
  };

  return (
    <div>
      <div
        className={`dropzone ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
      >
        <Icon.upload className="" />
        <div style={{ fontSize: 15, fontWeight: 600, marginTop: 8 }}>Arrastra aquí tus pistas o haz clic para seleccionarlas</div>
        <div className="muted" style={{ marginTop: 6 }}>WAV · MP3 · FLAC · AAC/M4A · OGG — puedes seleccionar varios archivos a la vez</div>
        <div className="dim" style={{ marginTop: 6, fontSize: 11 }}>Los archivos originales se guardan sin modificar en el almacenamiento local de tu navegador. Nada se sube a internet.</div>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          hidden
          data-testid="file-input"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {items.length > 0 && (
        <div className="importlist">
          {items.map((it, idx) => (
            <div
              key={it.key}
              className={`importitem ${it.status === 'error' ? 'error' : ''} ${dragKey === it.key ? 'dragging' : ''}`}
              draggable
              onDragStart={() => setDragKey(it.key)}
              onDragEnd={() => setDragKey(null)}
              onDragOver={(e) => dragKey && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                dropOn(it.key);
              }}
            >
              <span className="grip" data-tip="Arrastra para reordenar">⋮⋮</span>
              <input type="color" className="swatch" value={it.color} onChange={(e) => patch(it.key, { color: e.target.value })} data-tip="Color identificador" />
              <div className="col" style={{ gap: 3, minWidth: 0 }}>
                <input className="input" style={{ height: 28 }} value={it.name} onChange={(e) => patch(it.key, { name: e.target.value })} aria-label="Nombre de la pista" />
                <span className="dim" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {it.file.name}
                  {it.error && <span style={{ color: '#fda4af' }}> — {it.error}</span>}
                </span>
              </div>
              <div className="col" style={{ gap: 4 }}>
                <span style={{ fontSize: 11 }} className={it.status === 'error' ? '' : 'muted'}>
                  {it.stage}
                  {it.status === 'loading' ? ` ${Math.round(it.progress * 100)}%` : ''}
                </span>
                <div className="progress">
                  <div style={{ width: `${it.progress * 100}%`, background: it.status === 'error' ? 'var(--danger)' : undefined }} />
                </div>
              </div>
              <span className="dim" style={{ fontSize: 11 }}>
                {it.result ? `${fmtTime(it.result.duration, false)} · ${it.result.channels === 1 ? 'mono' : 'estéreo'}` : ''}
              </span>
              <button className="iconbtn" onClick={() => move(it.key, -1)} disabled={idx === 0} aria-label="Subir" data-tip="Subir">
                <Icon.up />
              </button>
              <button className="iconbtn" onClick={() => move(it.key, 1)} disabled={idx === items.length - 1} aria-label="Bajar" data-tip="Bajar">
                <Icon.down />
              </button>
              <button className="iconbtn" onClick={() => remove(it)} aria-label="Eliminar" data-tip="Eliminar archivo importado">
                <Icon.trash />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
