'use client';
import { useKept } from './back';

export const PAGE = 20;
type Dir = 'asc' | 'desc';
/** The columns that sort, which are only dates and amounts: key -> heading. */
export type Cols = Record<string, string>;
export type Table = ReturnType<typeof useTable>;

/**
 * Which page a table is on and how it is sorted. `normal` is its order when no column is chosen, such as '-date' for newest first.
 * A change of `filter` goes back to page 1; Back finds it as it was left.
 */
export function useTable(name: string, cols: Cols, normal: string, filter = '') {
  const [kept, set] = useKept(`${name}.table`, { key: '', dir: 'asc' as Dir, page: 1, filter });
  // A column that is no longer shown can't be the one sorted by.
  const s = kept.key in cols ? kept : { ...kept, key: '' };
  const page = s.filter === filter ? s.page : 1;
  const by = s.key || normal.replace('-', '');
  const dir: Dir = s.key ? s.dir : normal.startsWith('-') ? 'desc' : 'asc';
  const sort = (key: string, dir: Dir = 'asc') => set({ key, dir, page: 1, filter });
  return {
    cols, by, dir, page, chosen: s.key, query: `sort=${by}&dir=${dir}&page=${page}`, sort,
    go: (page: number) => set({ ...s, page, filter }),
    /** Each click on a heading: ascending, descending, then back to normal. */
    click: (key: string) => (key !== s.key ? sort(key) : s.dir === 'asc' ? sort(key, 'desc') : sort('')),
  };
}

/** Sorts rows that are already in the browser. Blanks stay last either way. */
export function sorted<T>(rows: T[], t: Table, value: Record<string, (r: T) => string | number | null | undefined>) {
  const of = value[t.by];
  const blank = (v: unknown) => v === null || v === undefined || v === '';
  return [...rows].sort((x, y) => {
    const [a, b] = [of(x), of(y)];
    if (blank(a) || blank(b)) return Number(blank(a)) - Number(blank(b));
    return (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), undefined, { numeric: true })) * (t.dir === 'asc' ? 1 : -1);
  });
}
/** The rows of the current page. */
export const paged = <T,>(rows: T[], t: Table) => {
  const page = Math.min(t.page, Math.max(1, Math.ceil(rows.length / PAGE)));
  return rows.slice((page - 1) * PAGE, page * PAGE);
};
