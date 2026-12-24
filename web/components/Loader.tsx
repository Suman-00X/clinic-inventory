import type { ReactNode } from 'react';

const Spinner = () => <span className="spinner" role="status"><span className="sr">Loading</span></span>;

/** Fills the space where content will appear, with the spinner in its middle. */
export default function Loading({ rows = false }: { rows?: boolean }) {
  return <div className={`loading ${rows ? 'rows' : ''}`}><Spinner /></div>;
}

/** Keeps the last content in view, faded, with the spinner over it while newer content loads. */
export function LoadBox({ busy, children }: { busy: boolean; children: ReactNode }) {
  return <div className="load-box" aria-busy={busy}><div className="load-body">{children}</div>{busy && <div className="load-over"><Spinner /></div>}</div>;
}
