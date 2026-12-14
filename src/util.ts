export function uid(prefix = 'id'): string {
  const r = crypto.getRandomValues(new Uint32Array(2));
  return `${prefix}_${r[0].toString(36)}${r[1].toString(36)}`;
}

export function fmtTime(sec: number, withMs = true): string {
  if (!Number.isFinite(sec)) sec = 0;
  const neg = sec < 0;
  sec = Math.abs(sec);
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec * 1000) % 1000);
  const base = `${neg ? '-' : ''}${m}:${s.toString().padStart(2, '0')}`;
  return withMs ? `${base}.${ms.toString().padStart(3, '0')}` : base;
}

export function fmtDate(ts: number): string {
  return new Date(ts).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export const TRACK_COLORS = ['#8b5cf6', '#22d3ee', '#3b82f6', '#f472b6', '#34d399', '#fbbf24', '#f87171', '#a3e635', '#c084fc', '#38bdf8', '#fb923c', '#e879f9'];

/** Sugerencia de nombre a partir del archivo: "01 - Lead Vocal.wav" → "Lead Vocal". */
export function niceName(file: string): string {
  return file.replace(/\.[^.]+$/, '').replace(/^[\d\s._-]+/, '').replace(/[_]+/g, ' ').trim() || file;
}
