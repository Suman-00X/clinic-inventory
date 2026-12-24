'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import AdjustModal from '@/components/AdjustModal';
import Calculation from '@/components/Calculation';
import ClearFilters from '@/components/ClearFilters';
import DateFilter, { type Dates } from '@/components/DateFilter';
import { EntryButtons } from '@/components/InventoryTabs';
import Icon from '@/components/Icon';
import { categoryOptions } from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { day, isPriced, kindOf, money, nameOf, num } from '@/lib/format';
import { useSession } from '@/lib/session';

const KEYS = ['q', 'type', 'reason', 'stocked', 'by', 'category', 'material', 'supplier', 'adjusted', 'proof', 'from', 'to'];

export default function EntriesPage() {
  return <Suspense><Entries /></Suspense>;
}

function Entries() {
  const { can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [rows, setRows] = useState<any[] | null>(null);
  const [facets, setFacets] = useState<Record<string, string[]> | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [cleared, setCleared] = useState(0);
  const run = useRef(0);
  const filter = new URLSearchParams(KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : []))).toString();
  const [q, setQ] = useState(params.get('q') ?? '');
  // A clicked name can change the search from outside the box.
  useEffect(() => setQ(params.get('q') ?? ''), [params.get('q')]);

  async function load(after?: string) {
    const id = after ? run.current : ++run.current;
    if (after) setMore(true);
    try {
      const d = await api(`/entries?${filter}${after ? `&cursor=${after}` : ''}`);
      if (id !== run.current) return;
      setRows((r) => (after ? [...(r ?? []), ...d.items] : d.items));
      if (d.facets) setFacets(d.facets);
      setCursor(d.nextCursor);
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      setMore(false);
    }
  }
  useEffect(() => { void load(); }, [filter]);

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

  const v = (k: string) => params.get(k) ?? '';
  const kind = v('reason') ? `r${v('reason')}` : v('stocked') ? `s${v('stocked')}` : v('type');
  // Each dropdown lists only what matches the others.
  const pick = (k: string, label: string, empty: string, options: any[]) => <Select label={label} empty={empty} value={v(k)} onChange={(x) => set(k, x)} options={within(options, facets?.[k], v(k))} />;
  const range = new URLSearchParams([['from', v('from')], ['to', v('to')]].filter(([, x]) => x)).toString();
  return (
    <>
      <div className="head"><h1>Transactions</h1><div className="row">
        {can.export && <a className="btn" href={`/api/export/ledger?${range}`}>Export{range ? ' these dates' : ''}</a>}<EntryButtons /></div>
      </div>
      <div className="row filters">
        <input type="search" placeholder="Search #, product, supplier, note" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Type" empty="All types" value={kind} onChange={(x) => setAll({ type: x.startsWith('r') ? 'use' : x.startsWith('s') ? 'purchase' : x, reason: x.startsWith('r') ? x.slice(1) : '', stocked: x.startsWith('s') ? x.slice(1) : '' })}
          options={within([{ value: 'purchase', label: 'All expenses' }, { value: 's1', label: 'Products bought' }, { value: 's0', label: 'Other expenses' }, { value: 'use', label: 'All taken out' }, ...(meta?.reasons ?? []).map((r: any) => ({ value: `r${r.id}`, label: r.name, group: 'Taken out because' }))], facets?.kind, kind)} />
        {pick('category', 'Category', 'All categories', categoryOptions(meta?.categories))}
        {pick('material', 'Product', 'All products', toOptions(meta?.materials))}
        {pick('supplier', 'Supplier', 'All suppliers', toOptions(meta?.suppliers))}
        {pick('by', 'Entered by', 'Everyone', toOptions(meta?.people))}
        {pick('proof', 'Photo', 'Any photo', [{ value: '1', label: 'Photo attached' }, { value: '0', label: 'No photo' }])}
        {pick('adjusted', 'Corrections', 'Any status', [{ value: '1', label: 'Corrected only' }])}
        <DateFilter key={cleared} value={{ from: v('from'), to: v('to') }} onChange={(d: Dates) => setAll(d)} />
        <ClearFilters count={KEYS.filter((k) => v(k) && !['from', 'to', 'type'].includes(k)).length + Number(Boolean(v('type') && !v('reason') && !v('stocked'))) + Number(Boolean(v('from') || v('to')))} onClear={() => { setQ(''); setCleared(cleared + 1); router.replace('/entries'); }} />
      </div>
      <Alert>{error}</Alert>
      <div className="card table-wrap">
        {!rows ? <Loading rows /> : !rows.length ? <p className="muted">{filter ? 'No transactions match these filters.' : 'No transactions yet.'}</p> : (
          <table>
            <thead><tr><th className="hide-s">No.</th><th className="hide-s">Date</th><th>What</th><th className="r hide-s">Quantity</th><th className="r">Price</th></tr></thead>
            <tbody>{rows.map((e) => <Row key={e.id} e={e} />)}</tbody>
          </table>
        )}
        {cursor && <div className="actions"><button className="btn" disabled={more} onClick={() => load(cursor)}>{more ? 'Loading…' : 'Load more'}</button></div>}
      </div>
    </>
  );
}

/** A transaction; its reversals and corrections are sub-entries that open under it. */
function Row({ e: first }: { e: any }) {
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
  const out = e.type === 'use' ? '−' : e.net_qty !== null ? '+' : '';
  return (
    <Fragment>
      <tr>
        <td className="hide-s"><Link href={`/entries/${e.id}`}>#{e.serial}</Link></td>
        <td className="nowrap hide-s">{day(e.entry_date)}</td>
        <td>
          <Link href={e.qty !== null ? `/products/${e.material_id}` : `/entries?material=${e.material_id}`}>{nameOf(e)}</Link> <Link href={e.reason_id ? `/entries?type=use&reason=${e.reason_id}` : `/entries?type=purchase&stocked=${e.qty !== null ? 1 : 0}`} className={`tag ${e.type !== 'use' ? (e.qty !== null ? 'g' : 'o') : e.reason === 'Used' ? '' : 'w'}`}>{kindOf(e)}</Link>
          <div className="muted small show-s"><Link href={`/entries/${e.id}`}>#{e.serial}</Link> · {day(e.entry_date)}{e.net_qty !== null && ` · ${out}${num(e.net_qty)} ${e.unit}`}</div>
          <div className="muted small">{e.supplier && <><Link href={`/entries?supplier=${e.supplier_id}`}>{e.supplier}</Link> · </>}{e.party && <><Link href={`/entries?q=${encodeURIComponent(e.party)}`}>{e.party}</Link> · </>}{e.qty === null && <><Link href={`/entries?category=${e.category_id}`}>{e.category}</Link> · </>}{e.batch_no && `Batch ${e.batch_no} · `}<Link href={`/entries?by=${e.created_by}`}>{e.created_by_name}</Link>{e.proof_id && <> · <a href={`/api/proofs/${e.proof_id}`} target="_blank" rel="noreferrer">Proof</a></>}</div>
          {(e.adj_count > 0 || may) && <div className="row-acts">
            {e.adj_count > 0 && <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="undo" size={14} /><b>{changed}</b> {e.adj_count} {e.adj_count > 1 ? 'corrections' : 'correction'} {open ? '▴' : '▾'}</button>}
            {may && <button className="link small" onClick={() => setAdjusting(true)}>Reverse / correct</button>}
          </div>}
          {adjusting && <AdjustModal entry={e} pricedByUser={isPriced(e)} onClose={() => setAdjusting(false)} onSaved={({ label, ...net }) => { setE({ ...e, ...net }); setAdjusting(false); setOpen(true); }} />}
        </td>
        <td className="r hide-s">{e.net_qty !== null && <>{out}{num(e.net_qty)} {e.unit}{e.net_qty !== e.qty && <s>{num(e.qty)}</s>}</>}</td>
        <td className="r">{isPriced(e) && <>{money(e.net_amount)}{e.net_amount !== e.amount && <s>{money(e.amount)}</s>}</>}</td>
      </tr>
      {open && (
        <tr className="sub"><td colSpan={5}>
          {error ? <Alert>{error}</Alert> : !data ? <Loading rows /> : <Calculation entry={data.entry} adjustments={data.adjustments} />}
          <Link className="small" href={`/entries/${e.id}`}>Full details</Link>
        </td></tr>
      )}
    </Fragment>
  );
}
