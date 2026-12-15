import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// ── Iconos (SVG inline) ──────────────────────────────────────
const P = (d: string) => (props: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d={d} />
  </svg>
);
export const Icon = {
  home: P('M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'),
  plus: P('M12 5v14M5 12h14'),
  folder: P('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'),
  studio: P('M4 6h16M4 12h16M4 18h16M8 4v4M15 10v4M11 16v4'),
  library: P('M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 11a1 1 0 1 0 1 1'),
  settings: P('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'),
  play: P('M7 4l13 8-13 8z'),
  pause: P('M7 4h3v16H7zM14 4h3v16h-3z'),
  stop: P('M6 6h12v12H6z'),
  start: P('M6 5v14M19 5l-10 7 10 7z'),
  undo: P('M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3'),
  redo: P('M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3'),
  save: P('M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v6h8M7 21v-7h10v7'),
  download: P('M12 3v12M7 10l5 5 5-5M4 21h16'),
  trash: P('M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3'),
  x: P('M6 6l12 12M18 6L6 18'),
  up: P('M12 19V5M5 12l7-7 7 7'),
  down: P('M12 5v14M5 12l7 7 7-7'),
  upload: P('M12 21V9M7 14l5-5 5 5M4 3h16'),
  zoomin: P('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3M11 8v6M8 11h6'),
  zoomout: P('M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3M8 11h6'),
  headphones: P('M3 18v-6a9 9 0 0 1 18 0v6M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z'),
  copy: P('M9 9h11v11H9zM5 15H4V4h11v1'),
  help: P('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01'),
  orbit: P('M12 12m-2 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0M3 12a9 4 0 1 0 18 0 9 4 0 1 0-18 0'),
  wand: P('M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8L19 13M17.8 6.2L19 5M3 21l9-9M12.2 6.2L11 5'),
  edit: P('M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'),
};

// ── Tooltips globales: cualquier elemento con data-tip ──────────
export function TooltipLayer() {
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    let timer: number | null = null;
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
      if (timer) clearTimeout(timer);
      if (!el) return setTip(null);
      timer = window.setTimeout(() => {
        const r = el.getBoundingClientRect();
        setTip({ text: el.dataset.tip || '', x: r.left + r.width / 2, y: r.bottom + 8 });
      }, 450);
    };
    const hide = () => {
      if (timer) clearTimeout(timer);
      setTip(null);
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mousedown', hide);
    document.addEventListener('wheel', hide, { passive: true });
    return () => {
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mousedown', hide);
      document.removeEventListener('wheel', hide);
    };
  }, []);
  if (!tip) return null;
  const left = Math.min(window.innerWidth - 290, Math.max(8, tip.x - 140));
  const top = tip.y + 60 > window.innerHeight ? tip.y - 70 : tip.y;
  return createPortal(<div className="tipbox" style={{ left, top }}>{tip.text}</div>, document.body);
}

export function Help({ text }: { text: string }) {
  return (
    <span className="help" data-tip={text}>
      ?
    </span>
  );
}

export function Switch({ on, onChange, tip }: { on: boolean; onChange: (v: boolean) => void; tip?: string }) {
  return <button className={`switch ${on ? 'on' : ''}`} onClick={(e) => (e.stopPropagation(), onChange(!on))} data-tip={tip} aria-pressed={on} />;
}

/** Deslizador con valor editable; onChange recibe el valor final numérico. */
export function Param(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  tip?: string;
  log?: boolean;
  digits?: number;
  def?: number;
  onChange: (v: number) => void;
}) {
  const { label, value, min, max, step = 0.01, unit = '', tip, log, digits = 2 } = props;
  const toSlider = (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : v);
  const fromSlider = (s: number) => (log ? min * Math.pow(max / min, s) : s);
  const [text, setText] = useState<string | null>(null);
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(0) : v.toFixed(digits));
  return (
    <label className="param" data-tip={tip}>
      <span>{label}</span>
      <input
        type="range"
        min={log ? 0 : min}
        max={log ? 1 : max}
        step={log ? 0.001 : step}
        value={toSlider(value)}
        onChange={(e) => props.onChange(fromSlider(parseFloat(e.target.value)))}
        onDoubleClick={() => props.def !== undefined && props.onChange(props.def)}
      />
      <input
        className="val"
        value={text ?? fmt(value) + unit}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          const v = parseFloat((text ?? '').replace(',', '.'));
          if (text !== null && Number.isFinite(v)) props.onChange(Math.min(max, Math.max(min, v)));
          setText(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">{children}</div>
    </div>,
    document.body,
  );
}

// ── Confirmaciones ──────────────────────────────────────────
type ConfirmReq = { title: string; text: string; danger?: boolean; ok?: string; resolve: (v: boolean) => void };
let pushConfirm: ((r: ConfirmReq) => void) | null = null;
export function confirmDialog(title: string, text: string, opts: { danger?: boolean; ok?: string } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!pushConfirm) return resolve(window.confirm(text));
    pushConfirm({ title, text, ...opts, resolve });
  });
}
export function ConfirmLayer() {
  const [req, setReq] = useState<ConfirmReq | null>(null);
  useEffect(() => {
    pushConfirm = setReq;
    return () => void (pushConfirm = null);
  }, []);
  if (!req) return null;
  const done = (v: boolean) => {
    req.resolve(v);
    setReq(null);
  };
  return (
    <Modal onClose={() => done(false)}>
      <h2>{req.title}</h2>
      <p className="muted" style={{ lineHeight: 1.6 }}>{req.text}</p>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
        <button className="btn" onClick={() => done(false)}>Cancelar</button>
        <button className={`btn ${req.danger ? 'danger' : 'primary'}`} autoFocus onClick={() => done(true)}>
          {req.ok ?? 'Confirmar'}
        </button>
      </div>
    </Modal>
  );
}

/** Hook: tamaño de un elemento (ResizeObserver). */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Ajusta un canvas a su tamaño CSS × devicePixelRatio y devuelve el contexto escalado. */
export function fitCanvas(c: HTMLCanvasElement, w: number, h: number) {
  const dpr = window.devicePixelRatio || 1;
  if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
    c.width = Math.floor(w * dpr);
    c.height = Math.floor(h * dpr);
    c.style.width = w + 'px';
    c.style.height = h + 'px';
  }
  const g = c.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

export function Logo({ size = 38 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64">
      <defs>
        <linearGradient id="lg" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset=".55" stopColor="#3b82f6" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="27" fill="none" stroke="url(#lg)" strokeWidth="3" opacity=".9" />
      <ellipse cx="32" cy="32" rx="27" ry="10" fill="none" stroke="url(#lg)" strokeWidth="2" opacity=".6" transform="rotate(-25 32 32)" />
      <circle cx="32" cy="32" r="7" fill="url(#lg)" />
      <circle cx="54" cy="22" r="3.5" fill="#22d3ee" />
    </svg>
  );
}

/** Hook: coincide con una media query (se actualiza al redimensionar). */
export function useMedia(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const f = () => setM(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, [q]);
  return m;
}
