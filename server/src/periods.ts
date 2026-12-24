// Calendar maths on 'YYYY-MM-DD' strings. The financial year runs April to March.
export const PERIODS = ['day', 'month', 'quarter', 'year'] as const;
export type Period = (typeof PERIODS)[number];
export type Range = { from: string; to: string; label: string };

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
const parts = (s: string) => s.split('-').map(Number) as [number, number, number];
export const addDays = (s: string, n: number) => {
  const [y, m, d] = parts(s);
  return iso(y, m - 1, d + n);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const fmt = (s: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(s));

/** The period containing `date`, moved by `offset` periods. */
export function periodRange(period: Period, date: string, offset = 0): Range {
  const [y, m, d] = parts(date);
  if (period === 'day') {
    const from = iso(y, m - 1, d + offset);
    return { from, to: from, label: fmt(from, { day: 'numeric', month: 'short', year: 'numeric' }) };
  }
  if (period === 'month') {
    const from = iso(y, m - 1 + offset, 1);
    return { from, to: iso(y, m + offset, 0), label: fmt(from, { month: 'short', year: 'numeric' }) };
  }
  if (period === 'quarter') {
    const start = Math.floor((m - 1) / 3) * 3 + offset * 3;
    const from = iso(y, start, 1);
    const [fy, fm] = parts(from);
    const q = fm >= 4 ? (fm - 1) / 3 : 4;
    return { from, to: iso(y, start + 3, 0), label: `Q${q} ${fyLabel(fm >= 4 ? fy : fy - 1)}` };
  }
  const start = (m >= 4 ? y : y - 1) + offset;
  return { from: iso(start, 3, 1), to: iso(start + 1, 3, 0), label: fyLabel(start) };
}

/** Any dates, compared with the same number of days just before them. */
export function customRange(from: string, to: string, today: string): { range: Range; previous: Range & { partial: boolean } } {
  const end = to > today && from <= today ? today : to;
  const days = daysBetween(from, end) + 1;
  return {
    range: { from, to, label: spanLabel(from, to) },
    previous: { from: addDays(from, -days), to: addDays(from, -1), label: days === 1 ? 'the day before' : `previous ${days} days`, partial: false },
  };
}
const spanLabel = (from: string, to: string) => {
  const d = (s: string, year: boolean) => fmt(s, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
  return from === to ? d(from, true) : `${d(from, from.slice(0, 4) !== to.slice(0, 4))} – ${d(to, true)}`;
};

/** Splits custom dates into chart columns: days, weeks, months, quarters or years, depending on the length. */
export function customBuckets(from: string, to: string): Range[] {
  const days = daysBetween(from, to) + 1;
  const unit: Period | 'week' = days <= 31 ? 'day' : days <= 120 ? 'week' : days <= 731 ? 'month' : days <= 1830 ? 'quarter' : 'year';
  const out: Range[] = [];
  for (let start = from; start <= to; start = addDays(out.at(-1)!.to, 1)) {
    const full = unit === 'week' ? { from: start, to: addDays(start, 6), label: '' } : periodRange(unit, start);
    const end = full.to < to ? full.to : to;
    const whole = unit !== 'week' && full.from === start && full.to === end;
    out.push({ from: start, to: end, label: whole ? full.label : spanLabel(start, end) });
  }
  return out;
}
const fyLabel = (y: number) => `FY ${y}-${String((y + 1) % 100).padStart(2, '0')}`;

/** The previous period; while the current one is still running, only as many days of it as have passed. */
export function previousRange(period: Period, date: string, today: string): Range & { partial: boolean } {
  const cur = periodRange(period, date);
  const prev = periodRange(period, date, -1);
  if (today < cur.from || today >= cur.to) return { ...prev, partial: false };
  const to = addDays(prev.from, daysBetween(cur.from, today));
  return { ...prev, to: to < prev.to ? to : prev.to, partial: true };
}
