'use client';
import { useId, useRef, type ReactNode } from 'react';
import { place } from './Select';

/** A small "i" that explains a figure. */
export default function Info({ about, children }: { about: string; children: ReactNode }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <span className="info">
      <button ref={button} type="button" className="info-btn" popoverTarget={id} aria-label={`What is ${about}?`}>i</button>
      <div id={id} popover="auto" className="pop pop-info" onBeforeToggle={(e) => e.newState === 'open' && place(e.currentTarget, button.current!, 280)}><b>{about}</b><p>{children}</p></div>
    </span>
  );
}
