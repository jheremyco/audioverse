import { useEffect, useState } from 'react';
import { getEngine } from '../engine/engine';

/** Estado del transporte (reproduciendo / tiempo) sin re-renderizar todo el árbol en cada fotograma. */
const listeners = new Set<() => void>();
export function notifyTransport() {
  listeners.forEach((f) => f());
}

export function usePlaying() {
  const [playing, setPlaying] = useState(getEngine().playing);
  useEffect(() => {
    const f = () => setPlaying(getEngine().playing);
    listeners.add(f);
    const off = getEngine().onEnded(() => notifyTransport());
    return () => {
      listeners.delete(f);
      off();
    };
  }, []);
  return playing;
}

/** Llama a fn en cada fotograma de animación. */
export function useRaf(fn: (t: number) => void, deps: unknown[] = []) {
  useEffect(() => {
    let id = 0;
    const loop = (t: number) => {
      fn(t);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export const transport = {
  async toggle() {
    const e = getEngine();
    if (e.playing) e.pause();
    else await e.play();
    notifyTransport();
  },
  async play(from?: number) {
    await getEngine().play(from);
    notifyTransport();
  },
  pause() {
    getEngine().pause();
    notifyTransport();
  },
  stop() {
    getEngine().stop();
    notifyTransport();
  },
  seek(t: number) {
    getEngine().seek(t);
    notifyTransport();
  },
};
