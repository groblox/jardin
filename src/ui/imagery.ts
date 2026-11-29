// Loads aerial-photo tiles for the map canvas, shared across renders, and re-renders the caller
// as tiles arrive (batched to one update per frame).
import { useEffect, useRef, useState } from 'react';

const cache = new Map<string, HTMLImageElement | 'error'>();
const listeners = new Set<() => void>();
let scheduled = false;

function notify() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    listeners.forEach((l) => l());
  });
}

function load(url: string) {
  if (cache.has(url)) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.decoding = 'async';
  img.onload = notify;
  img.onerror = () => {
    cache.set(url, 'error');
    notify();
  };
  img.src = url;
  cache.set(url, img);
  if (cache.size > 800) {
    // Drop the oldest entries (Map keeps insertion order).
    for (const k of [...cache.keys()].slice(0, 200)) cache.delete(k);
  }
}

/** A getter for loaded tile images (requests any missing ones) and a version that bumps as they load. */
export function useTiles(urls: string[]) {
  const [version, setV] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const l = () => mounted.current && setV((v) => v + 1);
    listeners.add(l);
    return () => {
      mounted.current = false;
      listeners.delete(l);
    };
  }, []);
  const key = urls.join('|');
  useEffect(() => urls.forEach(load), [key]);
  const get = (url: string): HTMLImageElement | null => {
    const c = cache.get(url);
    return c && c !== 'error' && c.complete && c.naturalWidth > 0 ? c : null;
  };
  return { get, version };
}
