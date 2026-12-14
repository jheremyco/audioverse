import { useRef, useState } from 'react';
import { useStore } from '../state/store';
import { getEngine } from '../engine/engine';
import { evalTrack } from '../engine/evaluate';
import { fitCanvas, useSize } from './common';
import { useRaf } from './transport';
import { hexA } from './Timeline';
import type { Project } from '../types';

type ViewMode = 'top' | 'front' | 'side' | '3d';
const LABELS: Record<ViewMode, string> = { top: 'Superior', front: 'Frontal', side: 'Lateral', '3d': '3D' };

interface Pt {
  x: number;
  y: number;
  z: number;
}

/**
 * Visualizador espacial. La posición de cada fuente se LEE de los AudioParam del PannerNode
 * (positionX/Y/Z) y del StereoPannerNode del motor: muestra exactamente lo que está sonando.
 * Las trayectorias (pasado/futuro) se calculan con la misma función evalTrack que programa el motor.
 */
export function SpatialView({ project }: { project: Project }) {
  const [mode, setMode] = useState<ViewMode>('3d');
  const [cam, setCam] = useState({ yaw: -0.6, pitch: 0.5 });
  const [wrapRef, size] = useSize<HTMLDivElement>();
  const ref = useRef<HTMLCanvasElement>(null);
  const selectedTrackId = useStore((s) => s.selectedTrackId);
  const infoRef = useRef<HTMLDivElement>(null);

  useRaf(() => {
    const c = ref.current;
    if (!c || size.w < 10 || size.h < 10) return;
    const W = size.w;
    const H = size.h;
    const g = fitCanvas(c, W, H);
    g.clearRect(0, 0, W, H);
    const engine = getEngine();
    const now = engine.getTime();
    const cx = W / 2;
    const cy = H / 2 + 6;
    const scale = Math.min(W * 0.75, H) / 2 / 3.4; // px por metro

    const proj = (p: Pt): { sx: number; sy: number; depth: number } => {
      if (mode === 'top') return { sx: cx + p.x * scale, sy: cy + p.z * scale, depth: 1 };
      if (mode === 'front') return { sx: cx + p.x * scale, sy: cy - p.y * scale, depth: 1 };
      if (mode === 'side') return { sx: cx + p.z * scale, sy: cy - p.y * scale, depth: 1 };
      // 3D: rotación de cámara + perspectiva
      const cyw = Math.cos(cam.yaw);
      const syw = Math.sin(cam.yaw);
      let x = p.x * cyw - p.z * syw;
      let z = p.x * syw + p.z * cyw;
      const cp = Math.cos(cam.pitch);
      const spi = Math.sin(cam.pitch);
      const y = p.y * cp - z * spi;
      z = p.y * spi + z * cp;
      const D = 9;
      const f = D / (D - z);
      x *= f;
      return { sx: cx + x * scale * 1.1, sy: cy - y * f * scale * 1.1, depth: f };
    };

    // ── escena ──
    g.lineWidth = 1;
    const ring = (r: number, plane: 'h' | 'v' | 'vs', color: string) => {
      g.strokeStyle = color;
      g.beginPath();
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const p = plane === 'h' ? { x: Math.sin(a) * r, y: 0, z: -Math.cos(a) * r } : plane === 'v' ? { x: Math.sin(a) * r, y: Math.cos(a) * r, z: 0 } : { x: 0, y: Math.cos(a) * r, z: Math.sin(a) * r };
        const s = proj(p);
        if (i === 0) g.moveTo(s.sx, s.sy);
        else g.lineTo(s.sx, s.sy);
      }
      g.stroke();
    };
    const planeMain = mode === 'top' || mode === '3d' ? 'h' : mode === 'front' ? 'v' : 'vs';
    for (const r of [1, 2, 3, 4]) ring(r, planeMain, r === 2 ? '#262b3d' : '#191c29');
    if (mode === '3d') {
      ring(2, 'v', '#141724');
      ring(2, 'vs', '#141724');
    }
    // ejes
    g.strokeStyle = '#1c2030';
    const axis = (a: Pt, b: Pt) => {
      const s1 = proj(a);
      const s2 = proj(b);
      g.beginPath();
      g.moveTo(s1.sx, s1.sy);
      g.lineTo(s2.sx, s2.sy);
      g.stroke();
    };
    axis({ x: -4, y: 0, z: 0 }, { x: 4, y: 0, z: 0 });
    axis({ x: 0, y: 0, z: -4 }, { x: 0, y: 0, z: 4 });
    if (mode !== 'top') axis({ x: 0, y: -3, z: 0 }, { x: 0, y: 3, z: 0 });
    g.fillStyle = '#4a5068';
    g.font = '10px system-ui';
    const lbl = (p: Pt, t: string) => {
      const s = proj(p);
      g.fillText(t, s.sx - g.measureText(t).width / 2, s.sy + 3);
    };
    if (mode === 'top' || mode === '3d') {
      lbl({ x: 0, y: 0, z: -4.3 }, 'FRENTE');
      lbl({ x: 0, y: 0, z: 4.3 }, 'DETRÁS');
      lbl({ x: -4.4, y: 0, z: 0 }, 'IZQ');
      lbl({ x: 4.4, y: 0, z: 0 }, 'DER');
    }
    if (mode === 'front') {
      lbl({ x: -4.4, y: 0, z: 0 }, 'IZQ');
      lbl({ x: 4.4, y: 0, z: 0 }, 'DER');
      lbl({ x: 0, y: 3.6, z: 0 }, 'ARRIBA');
      lbl({ x: 0, y: -3.6, z: 0 }, 'ABAJO');
    }
    if (mode === 'side') {
      lbl({ x: 0, y: 0, z: -4.4 }, 'FRENTE');
      lbl({ x: 0, y: 0, z: 4.4 }, 'DETRÁS');
      lbl({ x: 0, y: 3.6, z: 0 }, 'ARRIBA');
      lbl({ x: 0, y: -3.6, z: 0 }, 'ABAJO');
    }

    // ── oyente (cabeza) ──
    const head = proj({ x: 0, y: 0, z: 0 });
    const hr = 0.32 * scale * (mode === '3d' ? head.depth * 1.1 : 1);
    const grad = g.createRadialGradient(head.sx - hr * 0.3, head.sy - hr * 0.3, hr * 0.1, head.sx, head.sy, hr);
    grad.addColorStop(0, '#3a3560');
    grad.addColorStop(1, '#171a28');
    g.fillStyle = grad;
    g.strokeStyle = '#8b5cf6';
    g.beginPath();
    g.arc(head.sx, head.sy, hr, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // nariz (dirección a la que mira) y orejas
    const nose = proj({ x: 0, y: 0, z: -0.45 });
    const earL = proj({ x: -0.34, y: 0, z: 0 });
    const earR = proj({ x: 0.34, y: 0, z: 0 });
    if (mode !== 'front') {
      g.strokeStyle = '#c4b5fd';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(head.sx, head.sy);
      g.lineTo(nose.sx, nose.sy);
      g.stroke();
    }
    g.fillStyle = '#c4b5fd';
    for (const e of mode === 'side' ? [earR] : [earL, earR]) {
      g.beginPath();
      g.arc(e.sx, e.sy, 3, 0, Math.PI * 2);
      g.fill();
    }
    g.lineWidth = 1;

    // ── fuentes ──
    const lines: string[] = [];
    const items: { p: Pt; color: string; name: string; sel: boolean; trail: Pt[]; future: Pt[]; audible: boolean; stereo: boolean }[] = [];
    for (const t of project.tracks) {
      if (!t.active) continue;
      const spatialOn = t.spatial.enabled && project.renderMode !== 'stereo';
      const live = engine.readEngineFrame(t.id);
      let p: Pt;
      if (spatialOn && live) p = { x: live.x, y: live.y, z: live.z };
      else {
        // ruta estéreo: posición = valor real del StereoPannerNode sobre el arco frontal
        const pan = live ? live.pan : evalTrack(project, t, now).pan;
        const a = pan * (Math.PI / 2);
        p = { x: Math.sin(a) * 1.5, y: 0, z: -Math.cos(a) * 1.5 };
      }
      const trail: Pt[] = [];
      const future: Pt[] = [];
      if (spatialOn) {
        for (let k = 1; k <= 24; k++) {
          const f = evalTrack(project, t, now - k * 0.1);
          trail.push({ x: f.x, y: f.y, z: f.z });
          const ff = evalTrack(project, t, now + k * 0.12);
          future.push({ x: ff.x, y: ff.y, z: ff.z });
        }
      }
      const inRegion = now >= t.offset && now <= t.offset + t.duration;
      items.push({ p, color: t.color, name: t.name, sel: t.id === selectedTrackId, trail, future, audible: inRegion && !t.mute, stereo: !spatialOn });
      const az = (Math.atan2(p.x, -p.z) * 180) / Math.PI;
      const dist = Math.hypot(p.x, p.y, p.z);
      const el = (Math.asin(dist > 0 ? p.y / dist : 0) * 180) / Math.PI;
      lines.push(spatialOn ? `${t.name}: az ${az.toFixed(0)}° · el ${el.toFixed(0)}° · ${dist.toFixed(2)} m` : `${t.name}: paneo ${(live?.pan ?? 0).toFixed(2)} (estéreo)`);
    }
    // ordenar por profundidad en 3D
    if (mode === '3d') items.sort((a, b) => proj(a.p).depth - proj(b.p).depth);
    for (const it of items) {
      // trayectoria futura
      if (it.future.length) {
        g.strokeStyle = hexA(it.color, it.sel ? 0.55 : 0.28);
        g.setLineDash([3, 4]);
        g.beginPath();
        let s = proj(it.p);
        g.moveTo(s.sx, s.sy);
        for (const q of it.future) {
          s = proj(q);
          g.lineTo(s.sx, s.sy);
        }
        g.stroke();
        g.setLineDash([]);
        // estela pasada
        for (let i = 0; i < it.trail.length; i++) {
          const s2 = proj(it.trail[i]);
          g.fillStyle = hexA(it.color, 0.35 * (1 - i / it.trail.length));
          g.beginPath();
          g.arc(s2.sx, s2.sy, 2.2, 0, Math.PI * 2);
          g.fill();
        }
        // indicador de dirección (velocidad)
        const n = proj(it.future[1]);
        const s0 = proj(it.p);
        const dx = n.sx - s0.sx;
        const dy = n.sy - s0.sy;
        const len = Math.hypot(dx, dy);
        if (len > 1.5) {
          const ux = dx / len;
          const uy = dy / len;
          const ax = s0.sx + ux * 16;
          const ay = s0.sy + uy * 16;
          g.fillStyle = it.color;
          g.beginPath();
          g.moveTo(ax + ux * 6, ay + uy * 6);
          g.lineTo(ax - uy * 4, ay + ux * 4);
          g.lineTo(ax + uy * 4, ay - ux * 4);
          g.fill();
        }
      }
      // línea al oyente
      const s = proj(it.p);
      g.strokeStyle = hexA(it.color, 0.18);
      g.beginPath();
      g.moveTo(head.sx, head.sy);
      g.lineTo(s.sx, s.sy);
      g.stroke();
      // fuente
      const r = (it.sel ? 9 : 7) * (mode === '3d' ? proj(it.p).depth : 1);
      g.shadowColor = it.color;
      g.shadowBlur = it.audible ? 18 : 0;
      g.fillStyle = it.audible ? it.color : hexA(it.color, 0.35);
      g.beginPath();
      if (it.stereo) g.rect(s.sx - r * 0.8, s.sy - r * 0.8, r * 1.6, r * 1.6);
      else g.arc(s.sx, s.sy, r, 0, Math.PI * 2);
      g.fill();
      g.shadowBlur = 0;
      if (it.sel) {
        g.strokeStyle = '#fff';
        g.lineWidth = 2;
        g.stroke();
        g.lineWidth = 1;
      }
      g.fillStyle = '#e7e9f2';
      g.font = '600 11px system-ui';
      g.fillText(it.name, s.sx + r + 4, s.sy - r);
    }
    if (infoRef.current) infoRef.current.textContent = lines.join('   ·   ');
  }, [mode, cam, size.w, size.h, project, selectedTrackId]);

  const onDown = (e: React.PointerEvent) => {
    if (mode !== '3d') return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const c0 = cam;
    const move = (ev: PointerEvent) => setCam({ yaw: c0.yaw + (ev.clientX - x0) * 0.008, pitch: Math.max(-1.4, Math.min(1.4, c0.pitch + (ev.clientY - y0) * 0.008)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="viz" ref={wrapRef} data-testid="spatial-view">
      <div className="vtabs seg">
        {(Object.keys(LABELS) as ViewMode[]).map((m) => (
          <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
            {LABELS[m]}
          </button>
        ))}
      </div>
      <div style={{ position: 'absolute', top: 12, right: 12, fontSize: 11, color: '#5b6077', textAlign: 'right', lineHeight: 1.5 }}>
        Posiciones leídas del motor de audio en tiempo real
        <br />
        ● espacial · ■ estéreo · línea discontinua: trayectoria próxima
        {mode === '3d' && (
          <>
            <br />
            Arrastra para rotar la cámara
          </>
        )}
      </div>
      <canvas ref={ref} onPointerDown={onDown} style={{ cursor: mode === '3d' ? 'grab' : 'default' }} />
      <div className="vinfo" ref={infoRef} />
    </div>
  );
}
