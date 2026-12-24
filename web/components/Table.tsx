'use client';
import { useEffect, useRef } from 'react';
import { num } from '@/lib/format';
import { PAGE, type Table } from '@/lib/table';
import Icon from './Icon';

/** A heading that sorts its column: ascending (up arrow), then descending (down arrow), then back to normal. */
export function Th({ t, k, className }: { t: Table; k: string; className?: string }) {
  const on = t.chosen === k;
  return (
    <th className={className} aria-sort={on ? (t.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className={`sort ${on ? t.dir : ''}`} onClick={() => t.click(k)}>{t.cols[k]}
        <svg viewBox="0 0 10 14" width="9" height="13" aria-hidden="true"><path className="up" d="M5 1l4 5H1z" /><path className="down" d="M5 13L1 8h8z" /></svg>
      </button>
    </th>
  );
}

/** On a phone most columns are folded into one, so sorting has its own control. */
export function SortBar({ t }: { t: Table }) {
  return (
    <div className="sort-bar">
      <select aria-label="Sort by" value={t.chosen} onChange={(e) => t.sort(e.target.value)}><option value="">Sort: Normal order</option>{Object.entries(t.cols).map(([k, label]) => <option key={k} value={k}>Sort: {label}</option>)}</select>
      {t.chosen && <button type="button" className="btn small" aria-label={t.dir === 'asc' ? 'Lowest first. Switch to highest first' : 'Highest first. Switch to lowest first'} onClick={() => t.sort(t.chosen, t.dir === 'asc' ? 'desc' : 'asc')}>{t.dir === 'asc' ? '↑' : '↓'}</button>}
    </div>
  );
}

export function Pager({ page, total, onPage, size = PAGE }: { page: number; total: number; onPage: (page: number) => void; size?: number }) {
  const box = useRef<HTMLElement>(null);
  const pages = Math.max(1, Math.ceil(total / size));
  // The last page can disappear, for example after paying the only bill on it.
  useEffect(() => { if (total && page > pages) onPage(pages); }, [page, pages, total]);
  if (!total) return null;
  const at = Math.min(page, pages);
  const go = (p: number) => {
    onPage(p);
    const top = box.current?.closest('.card, .paged');
    if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start' });
  };
  const near = [...new Set([1, at - 1, at, at + 1, pages])].filter((p) => p >= 1 && p <= pages);
  return (
    <nav className="pager" aria-label="Pages" ref={box}>
      <span className="muted">{num((at - 1) * size + 1)}–{num(Math.min(at * size, total))} of {num(total)}</span>
      {pages > 1 && <div>
        <button type="button" className="prev" aria-label="Previous page" disabled={at === 1} onClick={() => go(at - 1)}><Icon name="chevron" size={16} /></button>
        {near.map((p, i) => <span key={p}>{i > 0 && p - near[i - 1] > 1 && <i>…</i>}<button type="button" aria-label={`Page ${p}`} aria-current={p === at ? 'page' : undefined} onClick={() => go(p)}>{p}</button></span>)}
        <button type="button" className="next" aria-label="Next page" disabled={at === pages} onClick={() => go(at + 1)}><Icon name="chevron" size={16} /></button>
      </div>}
    </nav>
  );
}
