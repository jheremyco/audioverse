import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { collectGarbage, requestPersistence, storageInfo } from '../storage/db';
import { fmtBytes } from '../util';
import { getEngine } from '../engine/engine';
import type { RenderMode } from '../types';

export function SettingsView() {
  const settings = useStore((s) => s.settings);
  const setSettings = useStore((s) => s.setSettings);
  const toast = useStore((s) => s.toast);
  const [info, setInfo] = useState<{ usage: number; quota: number; persisted: boolean } | null>(null);
  const refresh = () => storageInfo().then(setInfo);
  useEffect(() => void refresh(), []);
  const ctx = getEngine().ctx;
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <h1 style={{ fontSize: 26 }}>Configuración</h1>
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Usuario</h3>
        <label className="field" style={{ maxWidth: 320 }}>
          <span className="lbl">Nombre para mostrar</span>
          <input className="input" value={settings.userName} onChange={(e) => setSettings({ userName: e.target.value })} placeholder="Opcional" />
        </label>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Valores por defecto de nuevos proyectos</h3>
        <div className="grid2" style={{ gap: 14 }}>
          <label className="field">
            <span className="lbl">Motor de render</span>
            <select className="input" value={settings.renderMode} onChange={(e) => setSettings({ renderMode: e.target.value as RenderMode })}>
              <option value="binaural">Binaural HRTF</option>
              <option value="spatial3d">Espacial 3D (equal-power)</option>
              <option value="stereo">Paneo estéreo</option>
            </select>
          </label>
          <label className="field">
            <span className="lbl">Estilo</span>
            <select className="input" value={settings.style} onChange={(e) => setSettings({ style: e.target.value as '8D' | '16D' })}>
              <option value="16D">16D</option>
              <option value="8D">8D</option>
            </select>
          </label>
          <label className="field">
            <span className="lbl">Frecuencia de exportación</span>
            <select className="input" value={settings.sampleRate} onChange={(e) => setSettings({ sampleRate: +e.target.value as 44100 | 48000 | 96000 })}>
              <option value={44100}>44.1 kHz</option>
              <option value={48000}>48 kHz</option>
              <option value={96000}>96 kHz</option>
            </select>
          </label>
          <label className="row" style={{ marginTop: 20 }}>
            <input type="checkbox" checked={settings.autosave} onChange={(e) => setSettings({ autosave: e.target.checked })} /> Guardado automático (1,2 s después de cada cambio)
          </label>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Almacenamiento local</h3>
        <p className="muted" style={{ lineHeight: 1.6 }}>
          Los proyectos y los archivos de audio originales se guardan en la base de datos IndexedDB de este navegador, en este equipo. No se envían a ningún servidor.
          Límites: depende del espacio libre en disco y de la política del navegador (normalmente hasta un porcentaje del disco). El navegador puede borrar los datos si
          falta espacio, salvo que concedas almacenamiento persistente. Borrar los datos del sitio elimina también los proyectos. Durante la edición, el audio
          decodificado ocupa memoria RAM (≈ 23 MB por minuto de audio estéreo a 48 kHz y por pista).
        </p>
        {info && (
          <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
            <span className="tag">Usado: {fmtBytes(info.usage)}</span>
            <span className="tag">Cuota: {fmtBytes(info.quota)}</span>
            <span className="tag">{info.persisted ? 'Persistente ✓' : 'No persistente'}</span>
          </div>
        )}
        <div className="row" style={{ marginTop: 12 }}>
          <button
            className="btn"
            onClick={async () => {
              const ok = await requestPersistence();
              toast(ok ? 'Almacenamiento persistente concedido.' : 'El navegador no concedió almacenamiento persistente.', ok ? 'success' : 'info');
              void refresh();
            }}
          >
            Solicitar almacenamiento persistente
          </button>
          <button
            className="btn"
            onClick={async () => {
              const n = await collectGarbage();
              toast(`${n} archivo(s) huérfano(s) eliminados.`);
              void refresh();
            }}
          >
            Limpiar archivos no usados
          </button>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Ayuda</h3>
        <div className="row" style={{ gap: 10 }}>
          <button className="btn" onClick={() => useStore.getState().setShowTutorial(true)}>
            Ver tutorial inicial
          </button>
        </div>
        <table className="simple" style={{ marginTop: 12 }}>
          <tbody>
            {[
              ['Espacio', 'Reproducir / pausa'],
              ['Inicio / Enter', 'Volver al inicio'],
              ['← / →', 'Mover cursor 1 s (Mayús: 10 s)'],
              ['Ctrl+Z / Ctrl+Y', 'Deshacer / rehacer'],
              ['Ctrl+S', 'Guardar'],
              ['Ctrl+E', 'Exportar'],
              ['Ctrl+C / Ctrl+V', 'Copiar / pegar keyframes (en el cursor)'],
              ['Supr', 'Borrar keyframes o movimiento seleccionado'],
              ['M / S', 'Mute / Solo de la pista seleccionada'],
              ['B', 'Comparar original / procesado'],
              ['+ / -  ·  Ctrl+rueda', 'Zoom horizontal'],
              ['Mayús+rueda', 'Desplazar la línea de tiempo'],
            ].map(([k, d]) => (
              <tr key={k}>
                <td style={{ width: 200 }}>
                  <span className="kbd">{k}</span>
                </td>
                <td className="muted">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <h3>Motor de audio</h3>
        <p className="muted" style={{ lineHeight: 1.6 }}>
          AudioContext a {ctx.sampleRate} Hz · latencia base {((ctx.baseLatency || 0) * 1000).toFixed(1)} ms
          {('outputLatency' in ctx && (ctx as AudioContext).outputLatency) ? ` · salida ${((ctx as AudioContext).outputLatency * 1000).toFixed(1)} ms` : ''} ·
          HRTF: {typeof PannerNode !== 'undefined' ? 'disponible (PannerNode)' : 'no disponible'}.
        </p>
      </div>
    </div>
  );
}
