'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useRef, useState } from 'react';
import Calculation from '@/components/Calculation';
import DateFilter, { type Dates } from '@/components/DateFilter';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { TYPE_LABEL, day, money, num, type EntryType } from '@/lib/format';
import { useSession } from '@/lib/session';

const KEYS = ['q', 'type', 'category', 'material', 'supplier', 'from', 'to'];

export default function EntriesPage() {
  return <Suspense><Entries /></Suspense>;
}

function Entries() {
  const { can } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [rows, setRows] = useState<any[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [cleared, setCleared] = useState(0);
  const run = useRef(0);
  const filter = new URLSearchParams(KEYS.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : []))).toString();
  const [q, setQ] = useState(params.get('q') ?? '');

  async function load(after?: string) {
    const id = after ? run.current : ++run.current;
    if (after) setMore(true);
    try {
      const d = await api(`/entries?${filter}${after ? `&cursor=${after}` : ''}`);
      if (id !== run.current) return;
      setRows((r) => (after ? [...(r ?? []), ...d.items] : d.items));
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
  const range = new URLSearchParams([['from', v('from')], ['to', v('to')]].filter(([, x]) => x)).toString();
  return (
    <>
      <div className="head"><h1>Entries</h1>
        {can.export && <a className="btn" href={`/api/export/ledger?${range}`}>Export{range ? ' these dates' : ' all'} (CSV)</a>}
      </div>
      <div className="row filters">
        <input type="search" placeholder="Search #, material, supplier, note" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Type" value={v('type')} onChange={(e) => set('type', e.target.value)}><option value="">All types</option>{Object.entries(TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="Category" value={v('category')} onChange={(e) => set('category', e.target.value)}><option value="">All categories</option>{meta?.categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Material" value={v('material')} onChange={(e) => set('material', e.target.value)}><option value="">All materials</option>{meta?.materials.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Supplier" value={v('supplier')} onChange={(e) => set('supplier', e.target.value)}><option value="">All suppliers</option>{meta?.suppliers.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <DateFilter key={cleared} value={{ from: v('from'), to: v('to') }} onChange={(d: Dates) => setAll(d)} />
        {filter && <button className="link" onClick={() => { setQ(''); setCleared(cleared + 1); router.replace('/entries'); }}>Clear</button>}
      </div>
      <Alert>{error}</Alert>
      <div className="card table-wrap">
        {!rows ? <p className="muted">Loading…</p> : !rows.length ? <p className="muted">{filter ? 'No entries match these filters.' : 'No entries yet.'}</p> : (
          <table>
            <thead><tr><th className="hide-s">No.</th><th className="hide-s">Date</th><th>Entry</th><th className="r hide-s">Quantity</th><th className="r">Net amount</th></tr></thead>
            <tbody>{rows.map((e) => <Row key={e.id} e={e} />)}</tbody>
          </table>
        )}
        {cursor && <div className="actions"><button className="btn" disabled={more} onClick={() => load(cursor)}>{more ? 'Loading…' : 'Load more'}</button></div>}
      </div>
    </>
  );
}

function Row({ e }: { e: any }) {
  const [open, setOpen] = useState(false);
  const { data, error } = useApi(open ? `/entries/${e.id}` : null);
  const who = [e.supplier, e.party].filter(Boolean).join(' · ');
  return (
    <Fragment>
      <tr>
        <td className="muted hide-s">#{e.serial}</td>
        <td className="nowrap hide-s">{day(e.entry_date)}</td>
        <td>
          <Link href={`/entries/${e.id}`}>{e.material ?? e.category ?? e.supplier}</Link> <span className={`tag ${e.type === 'wastage' || e.type === 'count_out' ? 'w' : ''}`}>{TYPE_LABEL[e.type as EntryType]}</span>
          <div className="muted small show-s">#{e.serial} · {day(e.entry_date)}{e.net_qty !== null && ` · ${num(e.net_qty)} ${e.unit}`}</div>
          <div className="muted small">{who}{who && ' · '}{e.batch_no && `Batch ${e.batch_no} · `}{e.created_by_name}{e.proof_id && ' · Proof attached'}</div>
          {e.adj_count > 0 && <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}>↺ {e.adj_count} {e.adj_count > 1 ? 'adjustments' : 'adjustment'} {open ? '▴' : '▾'}</button>}
        </td>
        <td className="r hide-s">{e.net_qty !== null && <>{num(e.net_qty)} {e.unit}{e.net_qty !== e.qty && <s>{num(e.qty)}</s>}</>}</td>
        <td className="r">{money(e.net_amount)}{e.net_amount !== e.amount && <s>{money(e.amount)}</s>}</td>
      </tr>
      {open && (
        <tr className="sub"><td colSpan={5}>
          {error ? <Alert>{error}</Alert> : !data ? 'Loading…' : <Calculation entry={data.entry} adjustments={data.adjustments} />}
        </td></tr>
      )}
    </Fragment>
  );
}
