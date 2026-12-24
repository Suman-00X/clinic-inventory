'use client';
import { useEffect, useState } from 'react';

export type Dates = { from: string; to: string };
export const NO_DATES: Dates = { from: '', to: '' };

/** "?from=…&to=…", leaving out empty dates. */
export const dateQuery = (d: Dates) => {
  const q = new URLSearchParams(Object.entries(d).filter(([, v]) => v)).toString();
  return q && `?${q}`;
};

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

function presets(): [string, string, Dates][] {
  const today = new Intl.DateTimeFormat('en-CA').format(new Date());
  const [y, m, d] = today.split('-').map(Number);
  const fy = m >= 4 ? y : y - 1;
  return [
    ['today', 'Today', { from: today, to: today }],
    ['7', 'Last 7 days', { from: iso(y, m - 1, d - 6), to: today }],
    ['30', 'Last 30 days', { from: iso(y, m - 1, d - 29), to: today }],
    ['month', 'This month', { from: iso(y, m - 1, 1), to: iso(y, m, 0) }],
    ['last', 'Last month', { from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) }],
    ['fy', 'This financial year', { from: iso(fy, 3, 1), to: iso(fy + 1, 3, 0) }],
    ['lastfy', 'Last financial year', { from: iso(fy - 1, 3, 1), to: iso(fy, 3, 0) }],
  ];
}

/** From and To boxes. Half-typed years and reversed dates are not passed on. */
export function DateInputs({ value, onChange, both = false }: { value: Dates; onChange: (d: Dates) => void; both?: boolean }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft({ from: value.from, to: value.to }), [value.from, value.to]);
  const reversed = Boolean(draft.from && draft.to && draft.from > draft.to && draft.to >= '2000');
  const change = (next: Dates) => {
    setDraft(next);
    const ok = (s: string) => (s ? s >= '2000' && s.length === 10 : !both);
    if (ok(next.from) && ok(next.to) && !(next.from && next.to && next.from > next.to)) onChange(next);
  };
  return (
    <>
      <label className="date"><span>From</span><input type="date" min="2000-01-01" value={draft.from} onChange={(e) => change({ ...draft, from: e.target.value })} /></label>
      <label className="date"><span>To</span><input type="date" min="2000-01-01" value={draft.to} onChange={(e) => change({ ...draft, to: e.target.value })} /></label>
      {reversed && <span className="bad small date-error" role="alert">The From date must be on or before the To date.</span>}
    </>
  );
}

/** Date dropdown for lists; "Custom dates" opens the From and To boxes. */
export default function DateFilter({ value, onChange }: { value: Dates; onChange: (d: Dates) => void }) {
  const [custom, setCustom] = useState(false);
  const all = presets();
  const match = all.find(([, , d]) => d.from === value.from && d.to === value.to)?.[0];
  const empty = !value.from && !value.to;
  const mode = custom ? 'custom' : empty ? '' : match ?? 'custom';
  const pick = (k: string) => {
    setCustom(k === 'custom');
    if (k !== 'custom') onChange(all.find(([id]) => id === k)?.[2] ?? NO_DATES);
  };
  return (
    <>
      <select aria-label="Dates" value={mode} onChange={(e) => pick(e.target.value)}>
        <option value="">All dates</option>
        {all.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        <option value="custom">Custom dates…</option>
      </select>
      {mode === 'custom' && <DateInputs value={value} onChange={onChange} />}
    </>
  );
}
