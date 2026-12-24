'use client';
import { useKept } from './back';

export const PAGE = 20;
type Dir = 'asc' | 'desc';
/** Column key -> its heading, and whether it holds numbers or dates (those start with the highest). */
export type Cols = Record<string, readonly [label: string, high?: boolean]>;
export type Table = ReturnType<typeof useTable>;

/** Which page a table is on and how it is sorted. A change of `filter` goes back to page 1; Back finds it as it was left. */
export function useTable(name: string, cols: Cols, first: string, filter = '') {
  const start: Dir = cols[first][1] ? 'desc' : 'asc';
  const [s, set] = useKept(`${name}.table`, { key: first, dir: start, page: 1, filter });
  const page = s.filter === filter ? s.page : 1;
  return {
    cols, key: s.key, dir: s.dir, page, query: `sort=${s.key}&dir=${s.dir}&page=${page}`,
    go: (page: number) => set({ ...s, page, filter }),
    sort: (key: string, dir?: Dir) => set({ key, dir: dir ?? (key === s.key ? (s.dir === 'asc' ? 'desc' : 'asc') : cols[key][1] ? 'desc' : 'asc'), page: 1, filter }),
  };
}

/** Sorts rows that are already in the browser. Blanks stay last either way. */
export function sorted<T>(rows: T[], t: Table, value: Record<string, (r: T) => string | number | null | undefined>) {
  const of = value[t.key];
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
