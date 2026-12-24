'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import ClearFilters from '@/components/ClearFilters';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import { categoryOptions } from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { MODES, day, money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function BillsPage() {
  return <Suspense><Bills /></Suspense>;
}

function Bills() {
  const { can } = useSession();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [status, setStatus] = useState(params.get('status') ?? 'unpaid');
  const [supplier, setSupplier] = useState(params.get('supplier') ?? '');
  const [dates, setDates] = useState({ from: params.get('from') ?? NO_DATES.from, to: params.get('to') ?? NO_DATES.to });
  const [by, setBy] = useState(params.get('by') ?? '');
  const [category, setCategory] = useState('');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<any>(null);
  const [undo, setUndo] = useState<any>(null);
  const [cleared, setCleared] = useState(0);
  const run = useRef(0);
  const query = new URLSearchParams([['status', status === 'all' ? '' : status], ['supplier', supplier], ['by', by], ['category', category], ['from', dates.from], ['to', dates.to]].filter(([, v]) => v)).toString();

  async function load(cursor?: string) {
    const id = ++run.current;
    try {
      const next = await api(`/bills?${query}${cursor ? `&cursor=${cursor}` : ''}`);
      if (id !== run.current) return;
      setD((o: any) => (cursor ? { ...next, items: [...o.items, ...next.items] } : next));
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }
  useEffect(() => { void load(); }, [query]);
  if (!d) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <>
      <div className="head"><div><h1>Bills to pay back</h1><p className="muted">Whoever added a bill has already paid the supplier, so the money goes back to that person.</p></div>{can.export && <a className="btn" href={`/api/export/bills${dateQuery(dates)}`}>Export</a>}</div>
      <div className="row filters">
        <Select label="Status" empty="All bills" value={status === 'all' ? '' : status} onChange={(x) => setStatus(x || 'all')} options={within([{ value: 'unpaid', label: 'Not paid back' }, { value: 'paid', label: 'Paid back' }], d.facets.status, status)} />
        <Select label="Supplier" empty="All suppliers" value={supplier} onChange={setSupplier} options={within(toOptions(meta?.suppliers), d.facets.supplier, supplier)} />
        <Select label="Category" empty="All categories" value={category} onChange={setCategory} options={within(categoryOptions(meta?.categories), d.facets.category, category)} />
        <Select label="Entered by" empty="Everyone" value={by} onChange={setBy} options={within(toOptions(meta?.people), d.facets.by, by)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[supplier, by, category, dates.from || dates.to, status !== 'unpaid'].filter(Boolean).length} onClear={() => { setStatus('unpaid'); setSupplier(''); setBy(''); setCategory(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </div>
      <Alert>{error}</Alert>
      {status === 'paid' && (dates.from || dates.to) && <p className="muted small">Dates are when each bill was paid back.</p>}
      {d.people.length > 0 && (
        <div className="owed">{d.people.map((x: any) => (
          <section key={x.id} className={`card ${by === String(x.id) ? 'is-on' : ''}`}>
            <button className="owed-who" aria-pressed={by === String(x.id)} onClick={() => { setBy(by === String(x.id) ? '' : String(x.id)); setStatus('unpaid'); }}><span>{x.name}</span><strong>{money(x.due)}</strong><small>{x.bills} {x.bills === 1 ? 'bill' : 'bills'} not paid back</small></button>
            {/* Paying everything needs the full list in view, so not while other filters hide some bills. */}
            {can.admin && !supplier && !category && !dates.from && !dates.to && <button className="btn primary small" onClick={() => setPaying({ url: '/bills/pay-back', to: x.name, due: x.due, first: x.latest, what: `All ${x.bills} unpaid ${x.bills === 1 ? 'bill' : 'bills'}`, extra: { userId: x.id, total: x.due } })}>Pay back all</button>}
          </section>
        ))}</div>
      )}
      <div className="card table-wrap">
        {!d.items.length ? <p className="muted">{status === 'unpaid' ? 'Nothing to pay back.' : 'No bills match.'}</p> : (
          <table>
            <thead><tr><th>Paid by</th><th className="hide-s">Items</th><th className="r">Amount</th><th className="r">Status</th></tr></thead>
            <tbody>{d.items.map((b: any) => (
              <tr key={b.id}>
                <td><button className="link" onClick={() => setBy(String(b.created_by))}><b>{b.by}</b></button><div className="small"><Link href={`/entries/${b.lines[0].id}`}>#{b.serial}</Link> · {day(b.bill_date)}</div>
                  {b.supplier && <div className="small muted">from <button className="link small" onClick={() => setSupplier(String(b.supplier_id))}>{b.supplier}</button></div>}<div className="show-s small"><Items lines={b.lines} /></div></td>
                <td className="hide-s"><Items lines={b.lines} /></td>
                <td className="r">{money(b.amount)}{b.paid_amount > 0 && b.due > 0 && <div className="small muted">{money(b.due)} left</div>}</td>
                <td className="r wrap">
                  {b.due > 0 ? <>{can.admin ? <button className="btn small" onClick={() => setPaying({ url: `/bills/${b.id}/paid`, to: b.by, due: b.due, first: b.bill_date, what: `#${b.serial} · ${day(b.bill_date)}` })}>Mark as paid back</button> : <span className="tag w">{b.paid_amount ? 'Part paid back' : 'Not paid back'}</span>}</> : !b.paid_on ? <span className="tag">Nothing due</span> : <>
                    <span className="tag g">✓ Paid back</span><div className="small muted">{day(b.paid_on)}{b.paid_mode && ` · ${MODES[b.paid_mode as keyof typeof MODES]}`}</div>
                    {b.paid_proof_id && <a className="small" href={`/api/proofs/${b.paid_proof_id}`} target="_blank" rel="noreferrer">Payment proof</a>}
                    {can.admin && <button className="link small undo" onClick={() => setUndo(b)}>Undo</button>}</>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {d.nextCursor && <div className="actions"><button className="btn" onClick={() => load(d.nextCursor)}>Load more</button></div>}
      </div>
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
