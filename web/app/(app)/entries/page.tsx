'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import AdjustModal from '@/components/AdjustModal';
import Calculation from '@/components/Calculation';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DateFilter, { type Dates } from '@/components/DateFilter';
import { EntryButtons } from '@/components/InventoryTabs';
import Icon from '@/components/Icon';
import { categoryOptions } from '@/components/QuickAdd';
import Qty from '@/components/Qty';
import Loading, { LoadBox } from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { cash, day, isPriced, kindOf, money, nameOf, num } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { useTable, type Cols } from '@/lib/table';

const KEYS = ['q', 'type', 'reason', 'stocked', 'by', 'category', 'material', 'supplier', 'adjusted', 'proof', 'from', 'to'];

export default function EntriesPage() {
  return <Suspense><Entries /></Suspense>;
}

const ALL: Cols = { date: 'Date', price: 'Price' };
const BOUGHT: Cols = { date: 'Date', qty: 'Quantity', price: 'Price' };
const USED: Cols = { date: 'Date', qty: 'Quantity' };

function Entries() {
  const { can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [list, setList] = useState<{ tab: string; rows: any[] } | null>(null);
  const [facets, setFacets] = useState<Record<string, string[]> | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState('');
  const [cleared, setCleared] = useState(0);
  const run = useRef(0);
  const [loading, setLoading] = useState(false);
  const filter = new URLSearchParams(KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : []))).toString();
  const [q, setQ] = useState(params.get('q') ?? '');
  // A clicked name can change the search from outside the box.
  useEffect(() => setQ(params.get('q') ?? ''), [params.get('q')]);

  const v = (k: string) => params.get(k) ?? '';
  // The open tab: s1 = purchased, s0 = expenses, r3 = taken out for reason 3, nothing = all.
  const tab = v('reason') ? `r${v('reason')}` : v('stocked') ? `s${v('stocked')}` : '';
  const out = tab.startsWith('r');
  const t = useTable('entries', !tab ? ALL : out ? USED : tab === 's1' ? BOUGHT : ALL, '-date', filter);
  async function load() {
    const id = ++run.current;
    setLoading(true);
    try {
      const d = await api(`/entries?${filter}&${t.query}`);
      if (id !== run.current) return;
      setList({ tab, rows: d.items });
      setFacets(d.facets);
      setTotal(d.total);
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [filter, t.query]);

  const set = (k: string, v: string) => setAll({ [k]: v });
  const setAll = (values: Record<string, string>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(values)) if (v) p.set(k, v); else p.delete(k);
    router.replace(`/entries?${p}`, { scroll: false });
  };
  useEffect(() => {
    if (q === (params.get('q') ?? '')) return;
    const t = setTimeout(() => set('q', q), 300);
    return () => clearTimeout(t);
  }, [q]);

  /** Opens a tab, keeping the filters that also apply there. */
  const openTab = (to: string) => {
    const goods = to ? to !== 's0' : null;
    const fits = (id: string) => goods === null || meta?.categories.find((c: any) => String(c.id) === id)?.stocked === goods;
    const product = meta?.materials.find((m: any) => String(m.id) === v('material'));
    setAll({
      type: to ? (to.startsWith('r') ? 'use' : 'purchase') : '', stocked: to.startsWith('s') ? to.slice(1) : '', reason: to.startsWith('r') ? to.slice(1) : '',
      category: fits(v('category')) ? v('category') : '', material: product && fits(String(product.category_id)) ? v('material') : '', supplier: to.startsWith('r') ? '' : v('supplier'),
    });
  };
  const tabs = [['', 'All'], ['s1', 'Purchased'], ['s0', 'Expenses'], ...(meta?.reasons ?? []).filter((r: any) => r.active || `r${r.id}` === tab || facets?.kind.includes(`r${r.id}`)).map((r: any) => [`r${r.id}`, r.name])];
  const goods = tab ? tab !== 's0' : null;
  // Each dropdown lists only what matches the others.
  const pick = (k: string, label: string, empty: string, options: any[]) => <Select label={label} empty={empty} value={v(k)} onChange={(x) => set(k, x)} options={within(options, facets?.[k === 'type' ? 'kind' : k], v(k))} />;
  const rows = list?.tab === tab ? list.rows : null;
  // On a small phone the open tab can be outside the row, so bring it into view.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { bar.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab, tabs.length]);
  const range = new URLSearchParams([['from', v('from')], ['to', v('to')]].filter(([, x]) => x)).toString();
  return (
    <>
      <div className="head"><h1>Transactions</h1><div className="row">
        {can.export && <a className="btn" href={`/api/export/ledger?${range}`}>Export{range ? ' these dates' : ''}</a>}<EntryButtons /></div>
      </div>
      <div className="head tabs-row"><div className="tabs" ref={bar} role="group" aria-label="Type of transaction">{tabs.map(([k, l]) => <button key={k} aria-pressed={tab === k} onClick={() => openTab(k)}>{l}</button>)}</div></div>
      <Filters>
        <input type="search" placeholder="Search #, product, supplier, note" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        {!tab && pick('type', 'Type', 'All types', [{ value: 'purchase', label: 'All money spent' }, { value: 'use', label: 'All taken out' }])}
        {pick('category', 'Category', 'All categories', categoryOptions(meta?.categories.filter((c: any) => goods === null || c.stocked === goods)))}
        {pick('material', tab === 's0' ? 'Expense' : 'Product', tab === 's0' ? 'All expenses' : 'All products', toOptions(meta?.materials))}
        {!out && pick('supplier', 'Supplier', 'All suppliers', toOptions(meta?.suppliers))}
        {pick('by', 'Entered by', 'Everyone', toOptions(meta?.people))}
        {pick('proof', 'Photo', 'Any photo', [{ value: '1', label: 'Photo attached' }, { value: '0', label: 'No photo' }])}
        {pick('adjusted', 'Corrections', 'Any status', [{ value: '1', label: 'Corrected only' }])}
        <DateFilter key={cleared} value={{ from: v('from'), to: v('to') }} onChange={(d: Dates) => setAll(d)} />
        <ClearFilters count={KEYS.filter((k) => v(k) && !['from', 'to', 'type', 'stocked', 'reason'].includes(k)).length + Number(Boolean(v('type') && !tab)) + Number(Boolean(v('from') || v('to')))} onClear={() => { setQ(''); setCleared(cleared + 1); setAll({ ...Object.fromEntries(KEYS.map((k) => [k, ''])), ...(tab && { type: v('type'), stocked: v('stocked'), reason: v('reason') }) }); }} />
      </Filters>
      <Alert>{error}</Alert>
      <LoadBox busy={loading && Boolean(rows)}><div className="card table-wrap">
        {!rows ? <Loading rows /> : !rows.length ? <p className="muted">{filter ? 'No transactions match.' : 'No transactions yet.'}</p> : (
          <><SortBar t={t} /><table>
            <thead><tr><th className="hide-s">No.</th><Th t={t} k="date" className="hide-s" /><th className="lead">{tab === 's0' ? 'Expense' : 'Product'}</th>{!tab && <th className="hide-s">Type</th>}{tab === 's1' && <th className="hide-m">Supplier</th>}{tab === 's0' && <th className="hide-s">Category</th>}<th className="hide-m">Added by</th>{tab !== 's0' && (tab ? <Th t={t} k="qty" className={`q ${out ? '' : 'hide-s'}`} /> : <th className="q hide-s">Quantity</th>)}{!out && <Th t={t} k="price" className="r" />}<th><span className="sr">Correct</span></th></tr></thead>
            <tbody>{rows.map((e) => <Row key={e.id} e={e} tab={tab} />)}</tbody>
          </table></>
        )}
        <Pager page={t.page} total={total} onPage={t.go} />
      </div></LoadBox>
    </>
  );
}

/** A transaction; its corrections are sub-entries that open under it. */
function Row({ e: first, tab }: { e: any; tab: string }) {
  const { can, user } = useSession();
  const [e, setE] = useState(first);
  const [open, setOpen] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const { data, error } = useApi(open ? `/entries/${e.id}?n=${e.adj_count}` : null);
  const change = isPriced(e) && e.net_amount !== e.amount ? e.net_amount - e.amount : 0;
  const moved = e.net_qty !== null ? e.net_qty - e.qty : 0;
  const signed = (n: number, text: string) => `${n > 0 ? '+' : '−'}${text}`;
  const changed = change ? signed(change, money(Math.abs(change))) : moved ? signed(moved, `${num(Math.abs(moved))} ${e.unit}`) : 'no net change';
  // Only the person who added it, or an admin, can change it.
  const may = (can.admin || e.created_by === user.id) && (e.type === 'use' ? can.use : e.type === 'purchase' ? can.purchase : can.admin);
  // Inside a tab every row goes the same way, so the sign says nothing.
  const out = tab ? '' : e.type === 'use' ? '−' : e.net_qty !== null ? '+' : '';
  return (
    <Fragment>
      <tr>
        <td className="hide-s"><Link href={`/entries/${e.id}`}>#{e.serial}</Link></td>
        <td className="nowrap hide-s">{day(e.entry_date)}</td>
        <td className="lead">
          <Link href={e.qty !== null ? `/products/${e.material_id}` : `/entries/${e.id}`}>{nameOf(e)}</Link> {!tab && <span className="show-s in"><span className={`tag ${e.type !== 'use' ? (e.qty !== null ? 'g' : 'o') : e.reason === 'Used' ? '' : 'w'}`}>{kindOf(e)}</span></span>}
          <div className="muted small show-s"><Link href={`/entries/${e.id}`}>#{e.serial}</Link> · {day(e.entry_date)}{!tab.startsWith('r') && e.net_qty !== null && ` · ${out}${num(e.net_qty)} ${e.unit}`} · {e.created_by_name}</div>
          <div className="muted small">{tab === 's1' ? <span className="show-m">{e.supplier}{e.supplier && e.proof_id && ' · '}</span> : tab === 's0' ? <>{e.supplier}<span className="show-s in">{e.supplier && ' · '}{e.category}</span>{e.proof_id && <span className={e.supplier ? '' : 'show-s in'}> · </span>}</> : [e.supplier, e.qty === null && e.category].filter(Boolean).join(' · ')}{e.proof_id && <>{!tab && (e.supplier || e.qty === null) && ' · '}<a href={`/api/proofs/${e.proof_id}`} target="_blank" rel="noreferrer">Proof</a></>}</div>
          {e.adj_count > 0 && <div className="row-acts">
            <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="undo" size={14} /><b>{changed}</b> <span className="hide-s">{e.adj_count} {e.adj_count > 1 ? 'corrections' : 'correction'}</span> {open ? '▴' : '▾'}</button>
          </div>}
          {adjusting && <AdjustModal entry={e} pricedByUser={isPriced(e)} onClose={() => setAdjusting(false)} onSaved={({ label, ...net }) => { setE({ ...e, ...net }); setAdjusting(false); setOpen(true); }} />}
        </td>
        {!tab && <td className="hide-s"><span className={`tag ${e.type !== 'use' ? (e.qty !== null ? 'g' : 'o') : e.reason === 'Used' ? '' : 'w'}`}>{kindOf(e)}</span></td>}
        {tab === 's1' && <td className="hide-m wraps">{e.supplier}</td>}{tab === 's0' && <td className="hide-s">{e.category}</td>}
        <td className="hide-m">{e.created_by_name}</td>
        {tab !== 's0' && <td className={`q ${tab.startsWith('r') ? '' : 'hide-s'}`}>{e.net_qty !== null && <Qty n={e.net_qty} unit={e.unit} sign={out} was={e.qty} />}</td>}
        {!tab.startsWith('r') && <td className="r">{isPriced(e) && <>{cash(e.net_amount)}{e.net_amount !== e.amount && <s>{cash(e.amount)}</s>}</>}</td>}
        <td className="r last-act">{may && <button className="btn small" onClick={() => setAdjusting(true)}>Correct</button>}</td>
      </tr>
      {open && (
        <tr className="sub"><td colSpan={8}>
          {error ? <Alert>{error}</Alert> : !data ? <Loading rows /> : <Calculation entry={data.entry} adjustments={data.adjustments} />}
          <Link className="small" href={`/entries/${e.id}`}>Full details</Link>
        </td></tr>
      )}
    </Fragment>
  );
}
