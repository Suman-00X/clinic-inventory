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

function Change({ now, before, label, show = whole }: { now: number; before: number; label: string; show?: (n: number) => string }) {
  if (before <= 0) return <span className="muted small">{show(before)} {label}</span>;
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
  const inDates = `from=${d.range.from}&to=${d.range.to}`;
  const bought = `/entries?type=purchase&${inDates}`;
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
        <span className="muted small">{num(t.added)} added · {num(t.used)} used · {num(t.adjustments)} reversals and corrections</span>
      </div>
      <Alert>{error}</Alert>

      <div className="kpis">
        <Link className="card kpi" href={bought}><span className="muted">Total purchased</span><strong>{whole(t.stocked + t.other)}</strong><Change now={t.stocked + t.other} before={b.stocked + b.other} label={vs} /></Link>
        <Link className="card kpi" href={bought}><span className="muted">Inventory products</span><strong>{whole(t.stocked)}</strong><Change now={t.stocked} before={b.stocked} label={vs} /></Link>
        <Link className="card kpi" href={bought}><span className="muted">Other costs, not in inventory</span><strong>{whole(t.other)}</strong><Change now={t.other} before={b.other} label={vs} /></Link>
        <Link className="card kpi" href="/bills?status=paid"><span className="muted">Bills paid</span><strong>{whole(t.paid)}</strong><Change now={t.paid} before={b.paid} label={vs} /></Link>
        <Link className="card kpi" href={`/entries?type=use&${inDates}`}><span className="muted">Times products were used</span><strong>{num(t.used)}</strong><Change now={t.used} before={b.used} label={vs} show={num} /></Link>
        <Link className="card kpi" href="/stock"><span className="muted">Inventory value today</span><strong>{whole(d.stockValue)}</strong><span className="muted small">At the price paid</span></Link>
        <Link className="card kpi" href="/bills"><span className="muted">Unpaid bills today</span><strong>{whole(d.bills.due)}</strong><span className="muted small">{num(d.bills.unpaid)} {d.bills.unpaid === 1 ? 'bill' : 'bills'}</span></Link>
        <Link className="card kpi" href="/stock?low=1"><span className="muted">Low stock today</span><strong>{num(d.lowStock.length)}</strong><span className="muted small">{d.lowStock.length === 1 ? 'product' : 'products'} to reorder</span></Link>
      </div>

      <section className="card"><h2>Purchases over time</h2><TrendChart data={d.trend} /></section>

      <div className="grid2">
        <section className="card"><h2>Purchases by category</h2><RankBars rows={d.byCategory.map((c: any) => ({ ...c, href: `${bought}&category=${c.id}` }))} empty="Nothing bought in this period." /></section>
        <section className="card"><h2>Products used most often</h2>
          {d.used.length ? <ul className="plain">{d.used.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><Link className="nowrap plain-link" href={`/entries?type=use&material=${m.id}&${inDates}`}>{num(m.used)} {m.unit}{m.lost > 0 && <span className="bad small"> + {num(m.lost)} wasted or other</span>}</Link></li>
          ))}</ul> : <p className="muted">Nothing used in this period.</p>}</section>
        <section className="card"><h2>Low stock ({d.lowStock.length})</h2>
          {d.lowStock.length ? <ul className="plain">{d.lowStock.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><span className="nowrap"><span className="tag b">⚠ {num(m.on_hand - m.expired)} {m.unit}</span> <span className="muted small">level {num(m.min_stock)}</span></span></li>
          ))}</ul> : <p className="muted">All products are above their low-stock level.</p>}
        </section>
        <section className="card"><h2>Expiring within 90 days ({d.expiring.length})</h2>
          {expired.length > 0 && <p className="alert">{expired.length} expired {expired.length > 1 ? 'batches are' : 'batch is'} still in stock. Record {expired.length > 1 ? 'them' : 'it'} as wastage.</p>}
          {d.expiring.length ? <ul className="plain">{d.expiring.slice(0, 8).map((l: any) => (
            <li key={l.id}><span><Link href={`/products/${l.material_id}`}>{l.name}</Link> <span className="muted small">{l.batch_no} · {num(l.on_hand)} {l.unit}</span></span>
              <span className={`tag ${l.expiry < d.today ? 'b' : 'w'}`}>{l.expiry < d.today ? '⚠ Expired' : 'Expires'} {day(l.expiry)}</span></li>
          ))}</ul> : <p className="muted">No batches expire soon.</p>}
        </section>
      </div>
    </div>
  );
}
