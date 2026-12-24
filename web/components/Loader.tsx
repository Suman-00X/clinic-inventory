'use client';
import { useSyncExternalStore } from 'react';
import { isLoading, onLoading } from '@/lib/api';

/** The circle at the top left. Its ring turns while anything is loading or saving. */
export function LoaderRing({ letter = '' }: { letter?: string }) {
  const busy = useSyncExternalStore(onLoading, isLoading, () => true);
  return (
    <span className={`ring ${busy ? 'is-busy' : ''}`}>
      <span aria-hidden="true">{letter}</span>
      <span className="sr" role="status">{busy ? 'Loading' : ''}</span>
    </span>
  );
}

/** Soft shapes where the content will appear: a whole page, or only the rows of a list. */
export default function Loading({ rows = false }: { rows?: boolean }) {
  return rows ? <div className="skeleton rows" aria-hidden="true"><i /><i /><i /><i /><i /></div> : (
    <div className="skeleton" aria-hidden="true"><i className="sk-title" /><div className="sk-cards"><i /><i /><i /><i /></div><i className="sk-body" /></div>
  );
}
