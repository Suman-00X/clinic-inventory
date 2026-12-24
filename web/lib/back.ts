'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';

/* The pages visited in this tab, so Back can name the page it returns to. */
const KEY = 'trail';
let trail: string[] | null = null;
/** The page Back just returned to, until another page is opened. */
let backTo: string | null = null;
const listeners = new Set<() => void>();
function read(): string[] {
  if (!trail) try { trail = JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch { /* starts empty */ }
  return (trail ??= []);
}
function write(next: string[]) {
  trail = next;
  try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export const clearTrail = () => write([]);

/** Runs once, around every page. */
export function useTrail() {
  const path = usePathname();
  useEffect(() => {
    const pop = () => { if (location.pathname !== read().at(-1)) backTo = location.pathname; };
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);
  useLayoutEffect(() => {
    const t = read();
    if (t.at(-1) !== path) {
      const back = backTo === path;
      if (!back) backTo = null;
      const at = back ? t.lastIndexOf(path) : -1;
      write(at >= 0 ? t.slice(0, at + 1) : [...t, path].slice(-50));
    }
  }, [path]);
}
export const usePrevious = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => read().at(-2), () => undefined);

const kept = new Map<string, unknown>();
/** Like useState, but coming Back to the page finds the value as it was left. */
export function useKept<T>(name: string, initial: T) {
  const path = usePathname();
  const [value, set] = useState<T>(() => (backTo === path && kept.has(name) ? (kept.get(name) as T) : initial));
  useEffect(() => { kept.set(name, value); }, [name, value]);
  return [value, set] as const;
}
