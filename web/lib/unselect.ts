'use client';
import { useRef } from 'react';

/**
 * Two quick clicks or taps on something already selected clear it. A double click on something
 * not yet selected only selects it, so clicking twice out of habit never loses a choice.
 */
export function useUnselect() {
  const last = useRef({ key: '', at: 0 });
  return (key: string, selected: boolean, clear: () => void, select?: () => void) => {
    const now = Date.now();
    const twice = selected && last.current.key === key && now - last.current.at < 450;
    last.current = selected && !twice ? { key, at: now } : { key: '', at: 0 };
    if (twice) clear(); else if (!selected) select?.();
  };
}
