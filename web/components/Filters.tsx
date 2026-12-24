'use client';
import { useState, type ReactNode } from 'react';
import Icon from './Icon';

/** A row of filters. On phones only the search shows, and one button opens the rest. */
export default function Filters({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`filters ${open ? 'is-open' : ''}`}>
      {children}
      <button type="button" className="btn filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="gear" size={18} />{open ? 'Hide filters' : 'Filters'}</button>
    </div>
  );
}
