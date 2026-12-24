'use client';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { RankBars, TrendChart } from '@/components/charts';
import { DateInputs, NO_DATES } from '@/components/DateFilter';
import Icon from '@/components/Icon';
import Info from '@/components/Info';
import { EntryButtons } from '@/components/InventoryTabs';
import Loading from '@/components/Loader';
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
function Kpi({ title, value, href, info, tone, children }: { title: string; value: string; href: string; info: string; tone?: string; children: ReactNode }) {
  return (
    <div className={`card kpi ${tone ?? ''}`}>
      <div className="kpi-top"><Link className="cover" href={href}>{title}</Link><Info about={title}>{info}</Info></div>
      <strong>{value}</strong>{children}
    </div>
  );
}
const Title = ({ children, info }: { children: string; info: string }) => <div className="title"><h2>{children}</h2><Info about={children}>{info}</Info></div>;

export default function Dashboard() {
  const { can, user, unread } = useSession();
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
  const vs = d.previous.partial && period !== 'day' ? `same days of ${d.previous.label}` : d.previous.label;
  const inDates = `from=${d.range.from}&to=${d.range.to}`;
  const bought = `/entries?type=purchase&${inDates}`;
  const expired = d.expiring.filter((l: any) => l.expiry < d.today);
  return (
    <div style={{ opacity: loading ? 0.6 : 1 }}>
      <div className="head"><h1>Dashboard</h1><EntryButtons /></div>
      {(d.toPay.bills > 0 || unread > 0) && (
        <div className="notices">
          {d.toPay.bills > 0 && (
            <section className="notice pay">
              <span className="notice-icon"><Icon name="bill" size={24} /></span>
              <div><h2><Link className="cover" href={can.admin ? '/bills' : `/bills?by=${user.id}`}>{can.admin ? `${whole(d.toPay.total)} to pay back` : `You are owed ${whole(d.toPay.total)}`}</Link></h2>
                <p>{can.admin ? 'To the people who paid for these bills:' : `For ${num(d.toPay.bills)} ${d.toPay.bills === 1 ? 'bill' : 'bills'} you paid. Oldest first:`}</p>
                <ul>{d.toPay.items.map((x: any) => <li key={x.id}><span>{x.name} <span className="muted small">{can.admin ? `${x.count} ${x.count === 1 ? 'bill' : 'bills'}` : day(x.bill_date)}</span></span><b>{money(x.due)}</b></li>)}</ul></div>
              <span className="btn">{can.admin ? 'Pay back' : 'See bills'}</span>
            </section>
          )}
          {unread > 0 && (
            <section className="notice news">
              <span className="notice-icon"><Icon name="bell" size={24} /></span>
              <div><h2><Link className="cover" href="/alerts">{num(unread)} new {unread === 1 ? 'alert' : 'alerts'}</Link></h2><p>Price changes or corrected transactions since you last looked.</p></div>
              <span className="btn">Open</span>
            </section>
          )}
        </div>
      )}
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

      <div className="kpis">
        <Kpi title="Total expenses" tone="main" value={whole(t.stocked + t.other)} href={bought} info="Everything on the bills dated in this period: products for the inventory plus other expenses, after corrections. It counts whether the bill is paid or not."><Change now={t.stocked + t.other} before={b.stocked + b.other} label={vs} /></Kpi>
        <Kpi title="Products bought" value={whole(t.stocked)} href={`${bought}&stocked=1`} info="The part of total expenses spent on products that go into the inventory, such as medicines and gloves."><Change now={t.stocked} before={b.stocked} label={vs} /></Kpi>
        <Kpi title="Other expenses" value={whole(t.other)} href={`${bought}&stocked=0`} info="The part of total expenses that never enters the inventory, such as rent, electricity and repairs."><Change now={t.other} before={b.other} label={vs} /></Kpi>
        <Kpi title="Paid back" value={whole(t.paid)} href={`/bills?status=paid&${inDates}`} info="Money the admin paid back to the people who bought things, by the date it was marked as paid back. It can include older bills, so it is not part of total expenses."><Change now={t.paid} before={b.paid} label={vs} /></Kpi>
        <Kpi title="Times taken out" value={num(t.used)} href={`/entries?type=use&${inDates}`} info="How many times products were taken out of the inventory, for any reason. Only quantities change, so no price is counted."><Change now={t.used} before={b.used} label={vs} show={num} /></Kpi>
        <Kpi title="Inventory value" value={whole(d.stockValue)} href="/stock" info="What the products on the shelf today cost to buy. It does not depend on the period chosen above."><span className="muted small">Today, at the price paid</span></Kpi>
        <Kpi title="Still to pay back" value={whole(d.bills.due)} href="/bills" info="What is still owed to the people who added the bills, whatever the date."><span className="muted small">Today, {num(d.bills.unpaid)} {d.bills.unpaid === 1 ? 'bill' : 'bills'}</span></Kpi>
        <Kpi title="Low stock" value={num(d.lowStock.length)} href="/stock?low=1" info="Products at or below the low-stock level set for them. Expired stock is not counted as available."><span className="muted small">Today, {d.lowStock.length === 1 ? 'product' : 'products'} to reorder</span></Kpi>
      </div>

      <section className="card"><Title info="Each bar is one period. Blue is products bought, orange is other expenses. Click a colour to open only those transactions, or the space above the bar to open both.">Expenses over time</Title><TrendChart data={d.trend} /></section>

      <div className="grid2">
        <section className="card"><Title info="Total expenses of the period, split by category. Click one to see its transactions.">Expenses by category</Title><RankBars rows={d.byCategory.map((c: any) => ({ ...c, href: `${bought}&category=${c.id}` }))} empty="Nothing bought in this period." /></section>
        <section className="card"><Title info="Total expenses of the period, split by the person who added them, whether paid back or not. Click a person to see their transactions.">Spent by each person</Title><RankBars rows={d.byPerson.map((u: any) => ({ ...u, href: `${bought}&by=${u.id}` }))} empty="Nothing bought in this period." /></section>
        <section className="card"><Title info="Products taken out the most times in this period, with the quantity used. Quantity in red went out for another reason, such as wastage.">Taken out most often</Title>
          {d.used.length ? <ul className="plain">{d.used.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><Link className="nowrap plain-link" href={`/entries?type=use&material=${m.id}&${inDates}`}>{num(m.used)} {m.unit}{m.lost > 0 && <span className="bad small"> + {num(m.lost)} wasted or other</span>}</Link></li>
          ))}</ul> : <p className="muted">Nothing taken out in this period.</p>}</section>
        <section className="card"><Title info="Products to reorder: what is left that has not expired, next to the level set for the product.">Low stock</Title>
          {d.lowStock.length ? <ul className="plain">{d.lowStock.map((m: any) => (
            <li key={m.id}><Link href={`/products/${m.id}`}>{m.name}</Link><span className="nowrap"><span className="tag b">⚠ {num(m.on_hand - m.expired)} {m.unit}</span> <span className="muted small">level {num(m.min_stock)}</span></span></li>
          ))}</ul> : <p className="muted">All products are above their low-stock level.</p>}
        </section>
        <section className="card"><Title info="Stock on the shelf that has expired, or will within 90 days. Take out expired ones as wastage.">Expiring within 90 days</Title>
          {expired.length > 0 && <p className="alert">{expired.length} expired {expired.length > 1 ? 'lots are' : 'lot is'} still in stock. Take {expired.length > 1 ? 'them' : 'it'} out as wastage.</p>}
          {d.expiring.length ? <ul className="plain">{d.expiring.slice(0, 8).map((l: any) => (
            <li key={l.id}><span><Link href={`/products/${l.material_id}`}>{l.name}</Link> <span className="muted small">{num(l.on_hand)} {l.unit}</span></span>
              <span className={`tag ${l.expiry < d.today ? 'b' : 'w'}`}>{l.expiry < d.today ? '⚠ Expired' : 'Expires'} {day(l.expiry)}</span></li>
          ))}</ul> : <p className="muted">Nothing expires soon.</p>}
        </section>
      </div>
    </div>
  );
}
