'use client';
import { useUnselect } from '@/lib/unselect';
import { Star } from './ui';

/** Today and Yesterday in one tap, or any earlier date. */
export default function DayPicker({ label, today, value, onChange, error }: { label: string; today: string; value: string; onChange: (d: string) => void; error?: string }) {
  const tap = useUnselect();
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  return (
    <div className="field" role="group" aria-label={label}><span className="label">{label}<Star /></span>
      <div className="days">
        <button type="button" className="chip" aria-pressed={value === today} onClick={() => tap('today', value === today, () => onChange(''), () => onChange(today))}>Today</button>
        <button type="button" className="chip" aria-pressed={value === yesterday} onClick={() => tap('yesterday', value === yesterday, () => onChange(''), () => onChange(yesterday))}>Yesterday</button>
        <input type="date" aria-label={label} max={today} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
