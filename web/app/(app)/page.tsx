'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { RankBars, TrendChart } from '@/components/charts';
import { DateInputs, NO_DATES } from '@/components/DateFilter';
import Info from '@/components/Info';
import { EntryButtons } from '@/components/InventoryTabs';
import Loading, { LoadBox } from '@/components/Loader';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { useSession } from '@/lib/session';
import { day, money, num, whole } from '@/lib/format';

const PERIODS = [['day', 'Daily'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly'], ['custom', 'Custom']] as const;
const shift = (s: string, n: number) => new Date(Date.parse(s) + n * 86_400_000).toISOString().slice(0, 10);

function Change({ now, before, label, show = whole }: { now: number; before: number; label: string; show?: (n: number) => string }) {
  if (before <= 0) return <span className="muted small">{show(before)} {label}</span>;
  const pct = Math.round(((now - before) / before) * 100);
  return <span className="muted small">{pct === 0 ? 'No change vs' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs`} {label}</span>;
}

/** One figure: the card opens its list, the "i" explains it. */
function Kpi({ title, value, href, info, tone, children }: { title: string; value: string; href?: string; info: string; tone?: string; children: ReactNode }) {
  return (
    <div className={`card kpi ${tone ?? ''}`}>
      <div className="kpi-top">{href ? <Link className="cover" href={href}>{title}</Link> : <span>{title}</span>}<Info about={title}>{info}</Info></div>
      <strong>{value}</strong>{children}
    </div>
  );
}
const Title = ({ children, info }: { children: string; info: string }) => <div className="title"><h2>{children}</h2><Info about={children}>{info}</Info></div>;

export default function Dashboard() {
  const { can, user } = useSession();
  const [period, setPeriod] = useKept<string>('dashboard.period', 'month');
  const [date, setDate] = useKept('dashboard.date', '');
  const [dates, setDates] = useKept('dashboard.dates', NO_DATES);
  const custom = period === 'custom';
  const { data: d, error, loading } = useApi(`/dashboard?period=${period}${custom ? `&from=${dates.from}&to=${dates.to}` : date ? `&date=${date}` : ''}`);
  if (!d) return error ? <Alert>{error}</Alert> : <Loading />;

  const choose = (k: string) => {
    // Custom starts from the dates on screen.
    if (k === 'custom' && !custom) setDates({ from: d.range.from, to: d.range.to > d.today && d.range.from <= d.today ? d.today : d.range.to });
    setPeriod(k);
  };
  const t = d.totals, b = d.before;
  // While a period is still running, it is compared with the same days of the one before.
  const vs = d.previous.label;
  const inDates = `from=${d.range.from}&to=${d.range.to}`;
  const bought = `/entries?type=purchase&${inDates}`;
  return (
    <>
      <div className="head"><h1>Dashboard</h1><EntryButtons /></div>
      {d.toPay.total > 0 && <p className="to-pay"><span>{can.admin ? 'Amount to pay' : 'Amount owed to you'}</span><strong>{money(d.toPay.total)}</strong><Link className="btn" href={can.admin ? '/bills' : `/bills?by=${user.id}`}>See details</Link></p>}
      <div className="head">
        {custom ? <div className="row dates"><DateInputs both value={dates} onChange={setDates} /></div> : <div className="row">
          <button className="btn" aria-label="Previous period" onClick={() => setDate(shift(d.range.from, -1))}>‹</button>
          <b>{d.range.label}</b>
          <button className="btn" aria-label="Next period" disabled={d.range.to >= d.today} onClick={() => setDate(shift(d.range.to, 1))}>›</button>
          {(d.today < d.range.from || d.today > d.range.to) && <button className="link" onClick={() => setDate('')}>Today</button>}
        </div>}
        <div className="seg" role="group" aria-label="Period">
          {PERIODS.map(([k, l]) => <button key={k} aria-pressed={period === k} onClick={() => choose(k)}>{l}</button>)}
        </div>
      </div>
      <Alert>{error}</Alert>

      <LoadBox busy={loading}>
      <div className="kpis">
        <Kpi title="Total expenses" tone="main" value={whole(t.stocked + t.other)} info="Products bought plus other expenses, paid or not."><Change now={t.stocked + t.other} before={b.stocked + b.other} label={vs} /></Kpi>
        <Kpi title="Products bought" value={whole(t.stocked)} href={`${bought}&stocked=1`} info="Spent on products that go into the inventory."><Change now={t.stocked} before={b.stocked} label={vs} /></Kpi>
        <Kpi title="Other expenses" value={whole(t.other)} href={`${bought}&stocked=0`} info="Rent, electricity, repairs and anything else not kept in the inventory."><Change now={t.other} before={b.other} label={vs} /></Kpi>
        <Kpi title="Paid back" value={whole(t.paid)} href={`/bills?status=paid&${inDates}`} info="Paid back to the people who bought things, by payment date."><Change now={t.paid} before={b.paid} label={vs} /></Kpi>
        <Kpi title="Taken out" value={`${num(t.used)} ${t.used === 1 ? 'time' : 'times'}`} href={`/entries?type=use&${inDates}`} info="How many times products were taken out, for any reason."><Change now={t.used} before={b.used} label={vs} show={num} /></Kpi>
        <Kpi title="Inventory value" value={whole(d.stockValue)} href="/stock" info="What the products in stock today cost to buy."><span className="muted small">Today</span></Kpi>
      </div>

      <section className="card"><Title info="Click a colour to see those transactions.">Expenses over time</Title><TrendChart data={d.trend} /></section>

      <div className="masonry">
        {d.byCategory.length > 0 && <section className="card"><h2>Expenses by category</h2><RankBars rows={d.byCategory.map((c: any) => ({ ...c, href: `${bought}&category=${c.id}` }))} empty="" /></section>}
        {d.byPerson.length > 0 && <section className="card"><h2>Spent by each person</h2><RankBars rows={d.byPerson.map((u: any) => ({ ...u, href: `${bought}&by=${u.id}` }))} empty="" /></section>}
        {d.lowStock.length > 0 && <section className="card"><Title info="At or below the low-stock level set for the product.">Low stock</Title>
          <ul className="plain">{d.lowStock.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><span className="tag b">{num(m.on_hand - m.expired)} {m.unit} left</span></li>
          ))}</ul></section>}
        {d.expiring.length > 0 && <section className="card"><h2>Expiring within 90 days</h2>
          <ul className="plain">{d.expiring.slice(0, 8).map((l: any) => (
            <li key={l.id}><span><Link href={`/products/${l.material_id}`}>{l.name}</Link> <span className="muted small">{num(l.on_hand)} {l.unit}</span></span>
              <span className={`tag ${l.expiry < d.today ? 'b' : 'w'}`}>{l.expiry < d.today && 'Expired '}{day(l.expiry)}</span></li>
          ))}</ul></section>}
        {d.used.length > 0 && <section className="card"><Title info="Quantity used. Red went out for another reason, such as wastage.">Taken out most often</Title>
          <ul className="plain">{d.used.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><span className="nowrap">{num(m.used)} {m.unit}{m.lost > 0 && <span className="bad small"> + {num(m.lost)}</span>}</span></li>
          ))}</ul></section>}
      </div>
      </LoadBox>
    </>
  );
}
