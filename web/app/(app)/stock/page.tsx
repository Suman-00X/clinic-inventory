'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useState } from 'react';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import InventoryTabs from '@/components/InventoryTabs';
import Icon from '@/components/Icon';
import Qty from '@/components/Qty';
import Loading, { LoadBox } from '@/components/Loader';
import Select, { facets, toOptions, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { cash, day, money, num } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { paged, sorted, useTable, type Cols } from '@/lib/table';

export default function StockPage() {
  return <Suspense><Stock /></Suspense>;
}

const COLS: Cols = { name: ['Product'], category: ['Category'], status: ['Status'], in: ['In', true], out: ['Out', true], stock: ['In stock', true], value: ['Value', true], expiry: ['Next expiry'] };

function Stock() {
  const { can } = useSession();
  const [dates, setDates] = useKept('stock.dates', NO_DATES);
  const range = dateQuery(dates);
  const { data, error, loading } = useApi<any[]>(`/stock${range}`);
  const { data: meta } = useApi('/meta');
  const [q, setQ] = useKept('stock.q', '');
  const [cat, setCat] = useKept('stock.cat', '');
  const [status, setStatus] = useKept('stock.status', useSearchParams().get('low') === '1' ? 'low' : '');
  const [cleared, setCleared] = useState(0);
  const [open, setOpen] = useState<number | null>(null);
  const t = useTable('stock', COLS, 'name', [q, cat, status, range].join('|'));
  if (!data || !meta) return error ? <Alert>{error}</Alert> : <Loading />;

  const cats = meta.categories.filter((c: any) => c.stocked);
  const isLow = (m: any) => m.active && m.min_stock > 0 && m.on_hand - m.expired <= m.min_stock;
  const found = data.filter((m) => (m.active || m.on_hand > 0 || can.lists) && m.name.toLowerCase().includes(q.trim().toLowerCase()));
  const soon = new Date(Date.parse(meta.today) + 90 * 86_400_000).toISOString().slice(0, 10);
  const { rows, allowed } = facets(found, {
    category: (m: any) => [String(m.category_id)],
    status: (m: any) => [m.on_hand > 0 ? 'in' : 'out', isLow(m) ? 'low' : '', m.expired > 0 ? 'expired' : '', m.next_expiry && m.next_expiry >= meta.today && m.next_expiry <= soon ? 'soon' : ''],
  }, { category: cat, status });
  const stateOf = (m: any): [string, string] => (!m.active ? ['', 'Inactive'] : m.on_hand <= 0 ? ['b', 'Out of stock'] : m.expired > 0 ? ['b', `${num(m.expired)} expired`] : isLow(m) ? ['w', 'Low'] : ['g', 'In stock']);
  const list = sorted(rows, t, {
    name: (m) => m.name, category: (m) => m.category, stock: (m) => m.on_hand, value: (m) => m.value, expiry: (m) => m.next_expiry, in: (m) => m.moved_in, out: (m) => m.moved_out,
    // Whatever needs attention comes first.
    status: (m) => ['b', 'w', 'g', ''].indexOf(stateOf(m)[0]) * 2 + Number(m.on_hand > 0),
  });
  return (
    <>
      <InventoryTabs>{can.export && <a className="btn" href={`/api/export/stock${range}`}>Export</a>}</InventoryTabs>
      <Filters>
        <input type="search" placeholder="Search products" aria-label="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Category" empty="All categories" value={cat} onChange={setCat} options={within(toOptions(cats), allowed.category, cat)} />
        <Select label="Status" empty="Any stock level" value={status} onChange={setStatus} options={within([['in', 'In stock'], ['out', 'Out of stock'], ['low', 'Low stock'], ['expired', 'Has expired stock'], ['soon', 'Expires within 90 days']].map(([value, label]) => ({ value, label })), allowed.status, status)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[q, cat, status, range].filter(Boolean).length} onClear={() => { setQ(''); setCat(''); setStatus(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </Filters>
      <Alert>{error}</Alert>
      <LoadBox busy={loading}><div className="card table-wrap">
        {!rows.length ? <p className="muted">{data.length ? 'No products match.' : 'Nothing here yet.'}</p> : (
          <><SortBar t={t} /><table>
            <thead><tr><Th t={t} k="name" /><Th t={t} k="category" className="hide-s" /><Th t={t} k="status" className="hide-s" />{range && <><Th t={t} k="in" className="r hide-s" /><Th t={t} k="out" className="r hide-s" /></>}<Th t={t} k="stock" className="q" /><Th t={t} k="value" className="r hide-s" /><Th t={t} k="expiry" /></tr></thead>
            <tbody>{paged(list, t).map((m) => {
              const [tone, state] = stateOf(m);
              return (
                <Fragment key={m.id}>
                  <tr>
                    <td><Link className="name" href={`/products/${m.id}`}>{m.name}</Link><div className="small muted show-s">{m.category}</div>{tone !== 'g' && <div className="show-s"><span className={`tag ${tone}`}>{state}</span></div>}{range && <div className="small show-s">In {num(m.moved_in)} · Out {num(m.moved_out)}</div>}</td>
                    <td className="hide-s muted">{m.category}</td>
                    <td className="hide-s"><span className={`tag ${tone}`}>{state}</span></td>
                    {range && <><td className="r hide-s">{num(m.moved_in)}</td><td className="r hide-s">{num(m.moved_out)}</td></>}
                    <td className="q"><Qty n={m.on_hand} unit={m.unit} /></td>
                    <td className="r hide-s">{cash(m.value)}</td>
                    <td className="nowrap">{m.next_expiry ? <button className={`expiry ${m.next_expiry < meta.today ? 'bad' : ''}`} aria-expanded={open === m.id} aria-label={`Expiry dates of ${m.name}, next ${day(m.next_expiry)}`} onClick={() => setOpen(open === m.id ? null : m.id)}>{day(m.next_expiry)}<Icon name="chevron" size={14} /></button> : <span className="muted">–</span>}</td>
                  </tr>
                  {open === m.id && <tr className="sub"><td colSpan={8}><Lots id={m.id} unit={m.unit} /></td></tr>}
                </Fragment>
              );
            })}</tbody>
          </table></>
        )}
        <Pager page={t.page} total={rows.length} onPage={t.go} />
      </div></LoadBox>
    </>
  );
}

function Lots({ id, unit }: { id: number; unit: string }) {
  const { data, error } = useApi<any[]>(`/stock/${id}/lots`);
  if (!data) return error ? <Alert>{error}</Alert> : <Loading rows />;
  if (!data.length) return <p className="muted">No stock in hand.</p>;
  return (
    <ul className="plain">{data.map((l) => (
      <li key={l.id}><span><Link href={`/entries/${l.source_id}`}>#{l.serial}</Link> <span className="muted small">received {day(l.received)}{l.supplier && <> from {l.supplier}</>}{l.expiry && ` · expires ${day(l.expiry)}`}</span></span><span className="nowrap">{num(l.on_hand)} {unit} · {money(l.value)}</span></li>
    ))}</ul>
  );
}
