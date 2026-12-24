'use client';
import Link from 'next/link';
import { useState } from 'react';
import { RankBars, TrendChart } from '@/components/charts';
import { DateInputs, NO_DATES } from '@/components/DateFilter';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { day, num, whole } from '@/lib/format';

const PERIODS = [['day', 'Daily'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly'], ['custom', 'Custom']] as const;
const shift = (s: string, n: number) => new Date(Date.parse(s) + n * 86_400_000).toISOString().slice(0, 10);

function Change({ now, before, label }: { now: number; before: number; label: string }) {
  if (before <= 0) return <span className="muted small">{whole(before)} {label}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  return <span className="muted small">{pct === 0 ? 'No change vs' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs`} {label}</span>;
}

export default function Dashboard() {
  const [period, setPeriod] = useState<string>('month');
  const [date, setDate] = useState('');
  const [dates, setDates] = useState(NO_DATES);
  const custom = period === 'custom';
  const { data: d, error, loading } = useApi(`/dashboard?period=${period}${custom ? `&from=${dates.from}&to=${dates.to}` : date ? `&date=${date}` : ''}`);
  if (!d) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;

  const choose = (k: string) => {
    // Custom starts from the dates on screen.
    if (k === 'custom' && !custom) setDates({ from: d.range.from, to: d.range.to > d.today && d.range.from <= d.today ? d.today : d.range.to });
    setPeriod(k);
  };
  const t = d.totals, b = d.before;
  const vs = d.previous.partial && period !== 'day' ? `same days of ${d.previous.label}` : d.previous.label;
  const spend = t.purchase + t.expense;
  const expired = d.expiring.filter((l: any) => l.expiry < d.today);
  return (
    <div style={{ opacity: loading ? 0.6 : 1 }}>
      <div className="head">
        <h1>Dashboard</h1>
        <div className="seg" role="group" aria-label="Period">
          {PERIODS.map(([k, l]) => <button key={k} aria-pressed={period === k} onClick={() => choose(k)}>{l}</button>)}
        </div>
      </div>
      <div className="head">
        {custom ? <div className="row dates"><DateInputs both value={dates} onChange={setDates} /></div> : <div className="row">
          <button className="btn" aria-label="Previous period" onClick={() => setDate(shift(d.range.from, -1))}>‹</button>
          <b>{d.range.label}</b>
          <button className="btn" aria-label="Next period" disabled={d.range.to >= d.today} onClick={() => setDate(shift(d.range.to, 1))}>›</button>
          {(d.today < d.range.from || d.today > d.range.to) && <button className="link" onClick={() => setDate('')}>Today</button>}
        </div>}
        <span className="muted small">{num(t.entries)} entries · {num(t.adjustments)} reversals and corrections</span>
      </div>
      <Alert>{error}</Alert>

      <div className="kpis">
        <div className="card kpi"><span className="muted">Total spend</span><strong>{whole(spend)}</strong><Change now={spend} before={b.purchase + b.expense} label={vs} /></div>
        <div className="card kpi"><span className="muted">Purchases</span><span className="muted small">Materials bought for stock</span><strong>{whole(t.purchase)}</strong><Change now={t.purchase} before={b.purchase} label={vs} /></div>
        <div className="card kpi"><span className="muted">Expenses</span><span className="muted small">Rent, salaries, bills and other costs</span><strong>{whole(t.expense)}</strong><Change now={t.expense} before={b.expense} label={vs} /></div>
        <div className="card kpi"><span className="muted">Material used</span><strong>{whole(t.issue)}</strong><Change now={t.issue} before={b.issue} label={vs} /></div>
        <div className="card kpi"><span className="muted">Paid to suppliers</span><strong>{whole(t.payment)}</strong><Change now={t.payment} before={b.payment} label={vs} /></div>
        <div className="card kpi"><span className="muted">Wastage</span><strong>{whole(t.wastage)}</strong><Change now={t.wastage} before={b.wastage} label={vs} /></div>
        <div className="card kpi"><span className="muted">Stock value today</span><strong>{whole(d.stockValue)}</strong><Link className="small" href="/stock">View stock</Link></div>
        <div className="card kpi"><span className="muted">Supplier dues today</span><strong>{whole(d.dues.total)}</strong><Link className="small" href="/suppliers">View dues</Link></div>
      </div>

      <section className="card"><h2>Spending over time</h2><TrendChart data={d.trend} /></section>

      <div className="grid2">
        <section className="card"><h2>Spend by category</h2><RankBars rows={d.byCategory} empty="Nothing spent in this period." /></section>
        <section className="card"><h2>Most used materials</h2>
          <RankBars rows={d.topUsed.map((m: any) => ({ ...m, note: `${num(m.qty)} ${m.unit}` }))} empty="Nothing issued in this period." /></section>
        <section className="card"><h2>Low stock ({d.lowStock.length})</h2>
          {d.lowStock.length ? <ul className="plain">{d.lowStock.map((m: any) => (
            <li key={m.id}><span>{m.name}</span><span className="nowrap"><span className="tag b">⚠ {num(m.on_hand - m.expired)} {m.unit}</span> <span className="muted small">level {num(m.min_stock)}</span></span></li>
          ))}</ul> : <p className="muted">All materials are above their low-stock level.</p>}
        </section>
        <section className="card"><h2>Expiring within 90 days ({d.expiring.length})</h2>
          {expired.length > 0 && <p className="alert">{expired.length} expired {expired.length > 1 ? 'batches are' : 'batch is'} still in stock. Record {expired.length > 1 ? 'them' : 'it'} as wastage.</p>}
          {d.expiring.length ? <ul className="plain">{d.expiring.slice(0, 8).map((l: any) => (
            <li key={l.id}><span>{l.name} <span className="muted small">{l.batch_no} · {num(l.on_hand)} {l.unit}</span></span>
              <span className={`tag ${l.expiry < d.today ? 'b' : 'w'}`}>{l.expiry < d.today ? '⚠ Expired' : 'Expires'} {day(l.expiry)}</span></li>
          ))}</ul> : <p className="muted">No batches expire soon.</p>}
        </section>
      </div>
    </div>
  );
}
