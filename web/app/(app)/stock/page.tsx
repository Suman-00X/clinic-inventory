'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useState } from 'react';
import ClearFilters from '@/components/ClearFilters';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import InventoryTabs from '@/components/InventoryTabs';
import Loading from '@/components/Loader';
import Select, { facets, toOptions, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { day, money, num } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function StockPage() {
  return <Suspense><Stock /></Suspense>;
}

function Stock() {
  const { can } = useSession();
  const [dates, setDates] = useKept('stock.dates', NO_DATES);
  const range = dateQuery(dates);
  const { data, error } = useApi<any[]>(`/stock${range}`);
  const { data: meta } = useApi('/meta');
  const [q, setQ] = useKept('stock.q', '');
  const [cat, setCat] = useKept('stock.cat', '');
  const [status, setStatus] = useKept('stock.status', useSearchParams().get('low') === '1' ? 'low' : '');
  const [cleared, setCleared] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  if (!data || !meta) return error ? <Alert>{error}</Alert> : <Loading />;

  const cats = meta.categories.filter((c: any) => c.stocked);
  const isLow = (m: any) => m.active && m.min_stock > 0 && m.on_hand - m.expired <= m.min_stock;
  const found = data.filter((m) => (m.active || m.on_hand > 0 || can.lists) && m.name.toLowerCase().includes(q.trim().toLowerCase()));
  const soon = new Date(Date.parse(meta.today) + 90 * 86_400_000).toISOString().slice(0, 10);
  const { rows, allowed } = facets(found, {
    category: (m: any) => [String(m.category_id)],
    status: (m: any) => [m.on_hand > 0 ? 'in' : 'out', isLow(m) ? 'low' : '', m.expired > 0 ? 'expired' : '', m.next_expiry && m.next_expiry >= meta.today && m.next_expiry <= soon ? 'soon' : ''],
  }, { category: cat, status });
  return (
    <>
      <InventoryTabs>{can.export && <a className="btn" href={`/api/export/stock${range}`}>Export</a>}</InventoryTabs>
      <div className="row filters">
        <input type="search" placeholder="Search products" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Category" empty="All categories" value={cat} onChange={setCat} options={within(toOptions(cats), allowed.category, cat)} />
        <Select label="Status" empty="Any stock level" value={status} onChange={setStatus} options={within([['in', 'In stock'], ['out', 'Out of stock'], ['low', 'Low stock'], ['expired', 'Has expired stock'], ['soon', 'Expires within 90 days']].map(([value, label]) => ({ value, label })), allowed.status, status)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[q, cat, status, range].filter(Boolean).length} onClear={() => { setQ(''); setCat(''); setStatus(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </div>
      <Alert>{error}</Alert>
      {range && <p className="muted small">In and Out cover the chosen dates, after corrections. Everything else is stock as it is today.</p>}
      <div className="card table-wrap">
        {!rows.length ? <p className="muted">{data.length ? 'No products match.' : 'Nothing here yet. Choose Add expense to buy the first product.'}</p> : (
          <table>
            <thead><tr><th>Product</th>{range && <><th className="r hide-s">In</th><th className="r hide-s">Out</th></>}<th className="r">In stock</th><th className="r hide-s">Value</th><th className="hide-s">Next expiry</th><th /></tr></thead>
            <tbody>{rows.map((m) => (
              <Fragment key={m.id}>
                <tr>
                  <td><Link href={`/products/${m.id}`}>{m.name}</Link> {isLow(m) && <span className="tag b">⚠ Low</span>} {!m.active && <span className="tag">Inactive</span>}<div className="small"><button className="link quiet" onClick={() => setCat(String(m.category_id))}>{m.category}</button></div>{range && <div className="small show-s">In {num(m.moved_in)} · Out {num(m.moved_out)}</div>}</td>
                  {range && <><td className="r hide-s">{num(m.moved_in)}</td><td className="r hide-s">{num(m.moved_out)}</td></>}
                  <td className="r">{num(m.on_hand)} {m.unit}{m.expired > 0 && <div className="bad small">{num(m.expired)} expired</div>}</td>
                  <td className="r hide-s">{money(m.value)}</td>
                  <td className="nowrap hide-s">{m.next_expiry ? <span className={m.next_expiry < meta.today ? 'bad' : ''}>{day(m.next_expiry)}</span> : <span className="muted">None</span>}</td>
                  <td className="r acts"><button className="link" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>Expiry dates</button>{can.use && m.on_hand > 0 && <><span className="dot"> · </span><Link href={`/take-out?product=${m.id}`}>Take out</Link></>}</td>
                </tr>
                {open === m.id && <tr className="sub"><td colSpan={7}><Lots id={m.id} unit={m.unit} /><Link className="small" href={`/entries?material=${m.id}${range.replace('?', '&')}`}>{range ? 'Transactions for this product in these dates' : 'All transactions for this product'}</Link></td></tr>}
              </Fragment>
            ))}</tbody>
          </table>
        )}
      </div>
    </>
  );
}

function Lots({ id, unit }: { id: number; unit: string }) {
  const { data, error } = useApi<any[]>(`/stock/${id}/lots`);
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;
  if (!data.length) return <p className="muted">No stock in hand.</p>;
  return (
    <ul className="plain">{data.map((l) => (
      <li key={l.id}><span><Link href={`/entries/${l.source_id}`}>#{l.serial}</Link> <span className="muted small">received {day(l.received)}{l.supplier && <> from {l.supplier}</>}{l.expiry && ` · expires ${day(l.expiry)}`}</span></span><span className="nowrap">{num(l.on_hand)} {unit} · {money(l.value)}</span></li>
    ))}</ul>
  );
}
