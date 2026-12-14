import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { projectDuration } from '../engine/evaluate';
import { renderProject, tailLength } from '../engine/render';
import { decodeForExport } from '../engine/importer';
import type { EncodeMessage, EncodeRequest } from '../workers/encode.worker';
import type { ExportSettings } from '../types';
import { fmtBytes, fmtTime } from '../util';
import { Help, Icon, Modal } from './common';

type Phase = 'idle' | 'decoding' | 'rendering' | 'encoding' | 'done' | 'error';

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = useStore((s) => s.project)!;
  const update = useStore((s) => s.update);
  const es = project.exportSettings;
  const set = (patch: Partial<ExportSettings>) => update((p) => void Object.assign(p.exportSettings, patch), { history: false });
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ url: string; name: string; size: number; peakDb: number; gainDb: number; duration: number; clipped: number } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const duration = projectDuration(project);
  const sel = project.selection;
  const range = es.range === 'selection' && sel ? sel : { start: 0, end: duration };
  const tail = es.range === 'all' ? tailLength(project) : 0;
  const totalSec = range.end - range.start + tail;
  const ext = es.format === 'wav' ? 'wav' : 'mp3';
  const estBytes = es.format === 'wav' ? totalSec * es.sampleRate * 2 * (es.bitDepth / 8) : (totalSec * es.mp3Bitrate * 1000) / 8;
  const activeTracks = project.tracks.filter((t) => t.active);
  const busy = phase === 'decoding' || phase === 'rendering' || phase === 'encoding';

  useEffect(() => () => {
    workerRef.current?.terminate();
    if (result) URL.revokeObjectURL(result.url);
  }, [result]);

  const run = async () => {
    setError('');
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
    try {
      if (!activeTracks.length) throw new Error('No hay pistas activas para exportar.');
      if (es.format === 'mp3' && es.sampleRate === 96000) throw new Error('MP3 solo admite 44.1 o 48 kHz. Elige otra frecuencia o exporta en WAV.');
      setPhase('decoding');
      setProgress(0);
      const buffers = await decodeForExport(activeTracks.map((t) => t.fileId), es.sampleRate);
      setPhase('rendering');
      const rendered = await renderProject(project, buffers, {
        sampleRate: es.sampleRate,
        start: range.start,
        end: range.end,
        includeTail: es.range === 'all',
        onProgress: (p) => setProgress(p),
      });
      setPhase('encoding');
      setProgress(0);
      const channels = [rendered.getChannelData(0).slice(), rendered.getChannelData(1).slice()];
      const worker = new Worker(new URL('../workers/encode.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const req: EncodeRequest = {
        channels,
        sampleRate: es.sampleRate,
        format: es.format,
        bitDepth: es.bitDepth,
        mp3Bitrate: es.mp3Bitrate,
        normalize: es.normalize,
        normalizeTarget: es.normalizeTarget,
      };
      const msg = await new Promise<Extract<EncodeMessage, { type: 'done' }>>((resolve, reject) => {
        worker.onmessage = (e: MessageEvent<EncodeMessage>) => {
          if (e.data.type === 'progress') setProgress(e.data.value);
          else if (e.data.type === 'done') resolve(e.data);
          else reject(new Error(e.data.message));
        };
        worker.onerror = (e) => reject(new Error(e.message || 'Error en el codificador'));
        worker.postMessage(req, channels.map((c) => c.buffer));
      });
      worker.terminate();
      workerRef.current = null;
      const blob = new Blob([msg.data], { type: msg.mime });
      const name = `${(es.fileName || project.name).replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;
      setResult({ url: URL.createObjectURL(blob), name, size: blob.size, peakDb: msg.peakDb, gainDb: msg.gainDb, duration: rendered.duration, clipped: msg.clipped });
      setPhase('done');
      setProgress(1);
    } catch (e) {
      setPhase('error');
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const cancel = () => {
    workerRef.current?.terminate();
    workerRef.current = null;
    setPhase('idle');
  };

  return (
    <Modal onClose={() => !busy && onClose()}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2>Exportar mezcla</h2>
        <button className="iconbtn" onClick={onClose} disabled={busy} aria-label="Cerrar">
          <Icon.x />
        </button>
      </div>
      <p className="muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
        Se renderiza offline con el mismo motor que escuchas: {activeTracks.length} pistas activas, movimientos, automatizaciones, efectos y máster.
        {project.renderMode === 'binaural' ? ' Resultado: estéreo binaural HRTF (escuchar con auriculares).' : project.renderMode === 'spatial3d' ? ' Resultado: estéreo con panoramización 3D equal-power.' : ' Resultado: estéreo con paneo convencional.'}
      </p>
      <div className="grid2" style={{ marginTop: 14, gap: 14 }}>
        <label className="field">
          <span className="lbl">Nombre del archivo</span>
          <input className="input" value={es.fileName} onChange={(e) => set({ fileName: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
        </label>
        <div className="field">
          <span className="lbl">Formato</span>
          <div className="seg">
            {(['wav', 'mp3'] as const).map((f) => (
              <button key={f} className={es.format === f ? 'on' : ''} onClick={() => set({ format: f, ...(f === 'mp3' && es.sampleRate === 96000 ? { sampleRate: 48000 } : {}) })}>
                {f.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <span className="lbl">Frecuencia de muestreo</span>
          <select className="input" value={es.sampleRate} onChange={(e) => set({ sampleRate: +e.target.value as ExportSettings['sampleRate'] })}>
            <option value={44100}>44.1 kHz</option>
            <option value={48000}>48 kHz</option>
            <option value={96000} disabled={es.format === 'mp3'}>
              96 kHz {es.format === 'mp3' ? '(solo WAV)' : ''}
            </option>
          </select>
        </label>
        {es.format === 'wav' ? (
          <label className="field">
            <span className="lbl">Profundidad de bits</span>
            <select className="input" value={es.bitDepth} onChange={(e) => set({ bitDepth: +e.target.value as 16 | 24 | 32 })}>
              <option value={16}>16-bit PCM (con dither)</option>
              <option value={24}>24-bit PCM</option>
              <option value={32}>32-bit float</option>
            </select>
          </label>
        ) : (
          <label className="field">
            <span className="lbl">Tasa de bits MP3</span>
            <select className="input" value={es.mp3Bitrate} onChange={(e) => set({ mp3Bitrate: +e.target.value as ExportSettings['mp3Bitrate'] })}>
              {[128, 192, 256, 320].map((b) => (
                <option key={b} value={b}>
                  {b} kbps CBR
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="field">
          <span className="lbl">Rango</span>
          <div className="seg">
            <button className={es.range === 'all' ? 'on' : ''} onClick={() => set({ range: 'all' })}>
              Proyecto completo
            </button>
            <button className={es.range === 'selection' ? 'on' : ''} disabled={!sel} onClick={() => set({ range: 'selection' })} data-tip={sel ? '' : 'Selecciona una región arrastrando sobre la regla de tiempo'}>
              Selección
            </button>
          </div>
          <span className="dim" style={{ fontSize: 11 }}>
            {fmtTime(range.start)} → {fmtTime(range.end)}
            {tail > 0 ? ` + ${tail.toFixed(1)} s de cola (reverb/delay)` : ''}
          </span>
        </div>
        <div className="field">
          <span className="lbl">
            Normalización <Help text="Escala la mezcla para que el pico máximo alcance el nivel indicado. No altera la dinámica." />
          </span>
          <label className="row">
            <input type="checkbox" checked={es.normalize} onChange={(e) => set({ normalize: e.target.checked })} /> Normalizar a
            <select className="input" style={{ height: 28 }} value={es.normalizeTarget} disabled={!es.normalize} onChange={(e) => set({ normalizeTarget: +e.target.value })}>
              {[-0.1, -0.3, -1, -2, -3, -6].map((d) => (
                <option key={d} value={d}>
                  {d} dBFS
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        Duración: {fmtTime(totalSec)} · tamaño estimado: {fmtBytes(estBytes)} · estéreo (2 canales). FLAC y AAC no están disponibles todavía (fase 5).
      </div>

      {phase !== 'idle' && (
        <div className="col" style={{ marginTop: 14, gap: 6 }} data-testid="export-status">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span>
              {phase === 'decoding' && 'Decodificando originales a la frecuencia de exportación…'}
              {phase === 'rendering' && 'Renderizando movimientos, HRTF y efectos…'}
              {phase === 'encoding' && `Codificando ${ext.toUpperCase()}…`}
              {phase === 'done' && '✓ Exportación completada'}
              {phase === 'error' && <span style={{ color: '#fda4af' }}>Error: {error}</span>}
            </span>
            {busy && <span className="muted">{Math.round(progress * 100)}%</span>}
          </div>
          <div className="progress">
            <div style={{ width: `${(phase === 'done' ? 1 : progress) * 100}%` }} />
          </div>
        </div>
      )}

      {result && (
        <div className="card" style={{ marginTop: 14, padding: 14 }}>
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div className="col" style={{ gap: 2 }}>
              <b>{result.name}</b>
              <span className="dim" style={{ fontSize: 11 }}>
                {fmtBytes(result.size)} · {fmtTime(result.duration)} · pico {result.peakDb.toFixed(2)} dBFS
                {es.normalize ? ` · ganancia de normalización ${result.gainDb >= 0 ? '+' : ''}${result.gainDb.toFixed(2)} dB` : ''}
                {result.clipped > 0 ? ` · ${result.clipped} muestras recortadas (activa el limitador o baja el volumen)` : ''}
              </span>
            </div>
            <a className="btn primary" href={result.url} download={result.name} data-testid="download">
              <Icon.download /> Descargar
            </a>
          </div>
          <audio controls src={result.url} style={{ width: '100%', marginTop: 10 }} />
          <span className="dim" style={{ fontSize: 11 }}>Escucha aquí el archivo exportado para verificarlo antes de descargarlo.</span>
        </div>
      )}

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        {busy ? (
          <button className="btn" onClick={cancel} disabled={phase !== 'encoding'} data-tip="La codificación se puede cancelar; el render offline termina por sí solo">
            Cancelar
          </button>
        ) : (
          <button className="btn" onClick={onClose}>
            Cerrar
          </button>
        )}
        <button className="btn primary" onClick={run} disabled={busy} data-testid="run-export">
          <Icon.download /> {phase === 'done' ? 'Exportar de nuevo' : 'Exportar'}
        </button>
      </div>
    </Modal>
  );
}
