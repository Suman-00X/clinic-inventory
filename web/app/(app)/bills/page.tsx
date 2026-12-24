'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import { categoryOptions } from '@/components/QuickAdd';
import Loading, { LoadBox } from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { MODES, cash, day, money } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { useTable, type Cols } from '@/lib/table';

const COLS: Cols = { serial: ['Bill', true], date: ['Date', true], by: ['Paid by'], amount: ['Amount', true], status: ['Status', true] };

export default function BillsPage() {
  return <Suspense><Bills /></Suspense>;
}

function Bills() {
  const { can } = useSession();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [status, setStatus] = useKept('bills.status', params.get('status') ?? 'unpaid');
  const [supplier, setSupplier] = useKept('bills.supplier', params.get('supplier') ?? '');
  const [dates, setDates] = useKept('bills.dates', { from: params.get('from') ?? NO_DATES.from, to: params.get('to') ?? NO_DATES.to });
  const [by, setBy] = useKept('bills.by', params.get('by') ?? '');
  const [category, setCategory] = useKept('bills.category', '');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<any>(null);
  const [undo, setUndo] = useState<any>(null);
  const [cleared, setCleared] = useState(0);
  const run = useRef(0);
  const [loading, setLoading] = useState(false);
  const query = new URLSearchParams([['status', status === 'all' ? '' : status], ['supplier', supplier], ['by', by], ['category', category], ['from', dates.from], ['to', dates.to]].filter(([, v]) => v)).toString();

  const t = useTable('bills', COLS, 'date', query);
  async function load() {
    const id = ++run.current;
    setLoading(true);
    try {
      const next = await api(`/bills?${query}&${t.query}`);
      if (id !== run.current) return;
      setD(next);
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [query, t.query]);
  if (!d) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <>
      <div className="head"><h1>Bills</h1>{can.export && <a className="btn" href={`/api/export/bills${dateQuery(dates)}`}>Export</a>}</div>
      <Filters>
        <Select label="Status" empty="All bills" value={status === 'all' ? '' : status} onChange={(x) => setStatus(x || 'all')} options={within([{ value: 'unpaid', label: 'Not paid back' }, { value: 'paid', label: 'Paid back' }], d.facets.status, status)} />
        <Select label="Supplier" empty="All suppliers" value={supplier} onChange={setSupplier} options={within(toOptions(meta?.suppliers), d.facets.supplier, supplier)} />
        <Select label="Category" empty="All categories" value={category} onChange={setCategory} options={within(categoryOptions(meta?.categories), d.facets.category, category)} />
        <Select label="Entered by" empty="Everyone" value={by} onChange={setBy} options={within(toOptions(meta?.people), d.facets.by, by)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[supplier, by, category, dates.from || dates.to, status !== 'unpaid'].filter(Boolean).length} onClear={() => { setStatus('unpaid'); setSupplier(''); setBy(''); setCategory(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </Filters>
      <Alert>{error}</Alert>
      {d.people.length > 0 && (
        <div className="owed">{d.people.map((x: any) => (
          <section key={x.id} className={`card ${by === String(x.id) ? 'is-on' : ''}`}>
            <button className="owed-who" aria-pressed={by === String(x.id)} onClick={() => { setBy(by === String(x.id) ? '' : String(x.id)); setStatus('unpaid'); }}><span>{x.name}</span><strong>{money(x.due)}</strong><small>{x.bills} {x.bills === 1 ? 'bill' : 'bills'}</small></button>
            {/* Paying everything needs the full list in view, so not while other filters hide some bills. */}
            {can.admin && !supplier && !category && !dates.from && !dates.to && <button className="btn primary small" onClick={() => setPaying({ url: '/bills/pay-back', to: x.name, due: x.due, first: x.latest, what: `All ${x.bills} unpaid ${x.bills === 1 ? 'bill' : 'bills'}`, extra: { userId: x.id, total: x.due } })}>Pay all</button>}
          </section>
        ))}</div>
      )}
      <LoadBox busy={loading}><div className="card table-wrap">
        {!d.items.length ? <p className="muted">{status === 'unpaid' ? 'Nothing to pay back.' : 'No bills match.'}</p> : (
          <><SortBar t={t} /><table>
            <thead><tr><Th t={t} k="serial" className="hide-s" /><Th t={t} k="date" className="hide-s" /><Th t={t} k="by" className="lead" /><th className="hide-s">Items</th><Th t={t} k="amount" className="r" /><Th t={t} k="status" className="r" /></tr></thead>
            <tbody>{d.items.map((b: any) => (
              <tr key={b.id}>
                <td className="hide-s"><Link href={`/entries/${b.lines[0].id}`}>#{b.serial}</Link></td><td className="hide-s nowrap">{day(b.bill_date)}</td>
                <td className="lead"><b>{b.by}</b><div className="small show-s"><Link href={`/entries/${b.lines[0].id}`}>#{b.serial}</Link> · {day(b.bill_date)}</div>
                  {b.supplier && <div className="small muted show-s">from {b.supplier}</div>}<div className="show-s small"><Items lines={b.lines} /></div></td>
                <td className="hide-s"><Items lines={b.lines} />{b.supplier && <div className="small muted">{b.supplier}</div>}</td>
                <td className="r">{cash(b.amount)}{b.paid_amount > 0 && b.due > 0 && <div className="small muted">{money(b.due)} left</div>}</td>
                <td className="r wrap">
                  {b.due > 0 ? <>{can.admin ? <button className="btn small" onClick={() => setPaying({ url: `/bills/${b.id}/paid`, to: b.by, due: b.due, first: b.bill_date, what: `#${b.serial} · ${day(b.bill_date)}` })}>Mark paid</button> : <span className="tag w">{b.paid_amount ? 'Part paid back' : 'Not paid back'}</span>}</> : !b.paid_on ? <span className="tag">Nothing due</span> : <>
                    <span className="tag g">✓ Paid back</span><div className="small muted">{day(b.paid_on)}{b.paid_mode && ` · ${MODES[b.paid_mode as keyof typeof MODES]}`}</div>
                    {b.paid_proof_id && <a className="small" href={`/api/proofs/${b.paid_proof_id}`} target="_blank" rel="noreferrer">Payment proof</a>}
                    {can.admin && <button className="link small undo" onClick={() => setUndo(b)}>Undo</button>}</>}
                </td>
              </tr>
            ))}</tbody>
          </table></>
        )}
        <Pager page={t.page} total={d.total} onPage={t.go} />
      </div></LoadBox>
      {paying && <PayModal pay={paying} today={d.today} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); void load(); }} />}
      {undo && <UndoModal bill={undo} onClose={() => setUndo(null)} onSaved={() => { setUndo(null); void load(); }} />}
    </>
  );
}

function Items({ lines }: { lines: any[] }) {
  return <>{lines.slice(0, 3).map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link href={`/entries/${l.id}`}>{l.name}</Link></span>)}{lines.length > 3 && <> and <Link href={`/entries/${lines[3].id}`}>{lines.length - 3} more</Link></>}</>;
}

function PayModal({ pay, today, onClose, onSaved }: { pay: { url: string; to: string; due: number; first: string; what: string; extra?: object }; today: string; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ paidOn: today, mode: '', note: '' });
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(pay.url, { body: { ...pay.extra, ...v, proofId: proof?.id } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Pay back ${pay.to}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="calc"><div className="total"><span>{pay.to}<small>{pay.what}</small></span><span>{money(pay.due)}</span></div></div>
        <div className="cols">
          <Field label="Paid back on" required><input type="date" min={pay.first} max={today} value={v.paidOn} onChange={(e) => setV({ ...v, paidOn: e.target.value })} /></Field>
          <Field label="Payment mode"><Select what="payment mode" empty="Not given" value={v.mode} onChange={(mode) => setV({ ...v, mode })} options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} /></Field>
        </div>
        <Field label="Note" hint="such as a reference number"><input maxLength={300} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <ProofInput label="Proof of payment" value={proof} onChange={setProof} onBusy={setUploading} />
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || uploading}>{busy ? 'Saving…' : 'Mark as paid back'}</button></div>
      </form>
    </Modal>
  );
}

function UndoModal({ bill, onClose, onSaved }: { bill: any; onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function go() {
    setBusy(true);
    try {
      await api(`/bills/${bill.id}/paid`, { method: 'DELETE' });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Mark as not paid back?" onClose={onClose}>
      <p>{money(bill.amount)} will show as still owed to {bill.by}. Its payment date, note and proof are removed from the bill; the audit log keeps a record.</p>
      <Alert>{error}</Alert>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>Mark as not paid back</button></div>
    </Modal>
  );
}
