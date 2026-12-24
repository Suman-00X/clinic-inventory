'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { day, money, num } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function StockPage() {
  return <Suspense><Stock /></Suspense>;
}

function Stock() {
  const { can } = useSession();
  const [dates, setDates] = useState(NO_DATES);
  const range = dateQuery(dates);
  const { data, error } = useApi<any[]>(`/stock${range}`);
  const { data: meta } = useApi('/meta');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [low, setLow] = useState(useSearchParams().get('low') === '1');
  const [open, setOpen] = useState<number | null>(null);
  if (!data || !meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;

  const cats = meta.categories.filter((c: any) => c.stocked);
  const isLow = (m: any) => m.active && m.min_stock > 0 && m.on_hand - m.expired <= m.min_stock;
  const rows = data.filter((m) => (m.active || m.on_hand > 0 || can.lists) && (!cat || String(m.category_id) === cat) && (!low || isLow(m)) && m.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="head"><h1>Inventory</h1><div className="row">
        {can.export && <a className="btn" href={`/api/export/stock${range}`}>Export (CSV)</a>}
        {can.purchase && <Link className="btn primary" href="/add">Add product</Link>}
      </div></div>
      <div className="row filters">
        <input type="search" placeholder="Search products" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <DateFilter value={dates} onChange={setDates} />
        <button className="btn" aria-pressed={low} onClick={() => setLow(!low)}>{low ? 'Show all' : `Low stock only (${data.filter(isLow).length})`}</button>
      </div>
      <Alert>{error}</Alert>
      {range && <p className="muted small">In and Out cover the chosen dates, after reversals. Everything else is stock as it is today.</p>}
      <div className="card table-wrap">
        {!rows.length ? <p className="muted">{data.length ? 'No products match.' : 'Nothing here yet. Add a product to start.'}</p> : (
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
                  <td className="r acts"><button className="link" aria-expanded={open === m.id} onClick={() => setOpen(open === m.id ? null : m.id)}>Batches</button>{can.use && m.on_hand > 0 && <><span className="dot"> · </span><Link href={`/use?product=${m.id}`}>Use</Link></>}</td>
                </tr>
                {open === m.id && <tr className="sub"><td colSpan={7}><Lots id={m.id} unit={m.unit} /><Link className="small" href={`/entries?material=${m.id}${range.replace('?', '&')}`}>{range ? 'Entries for this product in these dates' : 'All entries for this product'}</Link></td></tr>}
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
  if (!data) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  if (!data.length) return <p className="muted">No stock in hand.</p>;
  return (
    <ul className="plain">{data.map((l) => (
      <li key={l.id}><span><Link href={`/entries/${l.source_id}`}>{l.batch_no || `#${l.serial}`}</Link> <span className="muted small">received {day(l.received)}{l.supplier && <> from <Link href={`/entries?supplier=${l.supplier_id}`}>{l.supplier}</Link></>}{l.expiry && ` · expires ${day(l.expiry)}`}</span></span><span className="nowrap">{num(l.on_hand)} {unit} · {money(l.value)}</span></li>
    ))}</ul>
  );
}
