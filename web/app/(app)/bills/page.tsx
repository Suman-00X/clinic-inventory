'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import Select, { toOptions } from '@/components/Select';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { MODES, day, money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function BillsPage() {
  return <Suspense><Bills /></Suspense>;
}

function Bills() {
  const { can, user } = useSession();
  const params = useSearchParams();
  const { data: meta } = useApi('/meta');
  const [status, setStatus] = useState(params.get('status') ?? 'unpaid');
  const [supplier, setSupplier] = useState(params.get('supplier') ?? '');
  const [dates, setDates] = useState({ from: params.get('from') ?? NO_DATES.from, to: params.get('to') ?? NO_DATES.to });
  const [mine, setMine] = useState(params.get('by') ?? '');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [paying, setPaying] = useState<any>(null);
  const [undo, setUndo] = useState<any>(null);
  const run = useRef(0);
  const query = new URLSearchParams([['status', status === 'all' ? '' : status], ['supplier', supplier], ['by', mine], ['from', dates.from], ['to', dates.to]].filter(([, v]) => v)).toString();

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
  if (!d) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <div className="head"><h1>Bills</h1>{can.export && <a className="btn" href={`/api/export/bills${dateQuery(dates)}`}>Export</a>}</div>
      <div className="row filters">
        <Select label="Status" empty="All bills" value={status === 'all' ? '' : status} onChange={(x) => setStatus(x || 'all')} options={[{ value: 'unpaid', label: 'Unpaid' }, { value: 'paid', label: 'Paid' }]} />
        <Select label="Supplier" empty="All suppliers" value={supplier} onChange={setSupplier} options={toOptions(meta?.suppliers)} />
        <DateFilter value={dates} onChange={setDates} />
      </div>
      <Alert>{error}</Alert>
      {mine && <p className="note">Only bills added by {mine === String(user.id) ? 'you' : 'one person'}. <button className="link" onClick={() => setMine('')}>Show all</button></p>}
      {status === 'paid' && (dates.from || dates.to) && <p className="muted small">Dates are when each bill was paid.</p>}
      <p>{d.totals.unpaid ? <><b>{money(d.totals.due)}</b> to pay on {d.totals.unpaid} {d.totals.unpaid > 1 ? 'bills' : 'bill'}.</> : 'Nothing to pay.'}</p>
      <div className="card table-wrap">
        {!d.items.length ? <p className="muted">{status === 'unpaid' ? 'No unpaid bills.' : 'No bills match.'}</p> : (
          <table>
            <thead><tr><th>Bill</th><th className="hide-s">Items</th><th className="r">Amount</th><th className="r">Status</th></tr></thead>
            <tbody>{d.items.map((b: any) => (
              <tr key={b.id}>
                <td><Link href={`/entries/${b.lines[0].id}`}>{b.reference || `#${b.serial}`}</Link><div className="small">{day(b.bill_date)}</div>
                  {b.supplier && <button className="link small" onClick={() => setSupplier(String(b.supplier_id))}>{b.supplier}</button>}<div className="show-s small"><Items lines={b.lines} /></div></td>
                <td className="hide-s"><Items lines={b.lines} /></td>
                <td className="r">{money(b.amount)}{b.paid_amount > 0 && b.due > 0 && <div className="small muted">{money(b.due)} left</div>}</td>
                <td className="r wrap">
                  {b.due > 0 ? <>{can.pay ? <button className="btn small" onClick={() => setPaying(b)}>Mark as paid</button> : <span className="tag w">{b.paid_amount ? 'Part paid' : 'Unpaid'}</span>}</> : !b.paid_on ? <span className="tag">Nothing due</span> : <>
                    <span className="tag g">✓ Paid</span><div className="small muted">{day(b.paid_on)}{b.paid_mode && ` · ${MODES[b.paid_mode as keyof typeof MODES]}`}</div>
                    {b.paid_proof_id && <a className="small" href={`/api/proofs/${b.paid_proof_id}`} target="_blank" rel="noreferrer">Payment proof</a>}
                    {can.pay && <button className="link small undo" onClick={() => setUndo(b)}>Undo</button>}</>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {d.nextCursor && <div className="actions"><button className="btn" onClick={() => load(d.nextCursor)}>Load more</button></div>}
      </div>
      {paying && <PayModal bill={paying} today={d.today} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); void load(); }} />}
      {undo && <UndoModal bill={undo} onClose={() => setUndo(null)} onSaved={() => { setUndo(null); void load(); }} />}
    </>
  );
}

function Items({ lines }: { lines: any[] }) {
  return <>{lines.slice(0, 3).map((l, i) => <span key={l.id}>{i > 0 && ', '}<Link href={`/entries/${l.id}`}>{l.name}</Link></span>)}{lines.length > 3 && <> and <Link href={`/entries/${lines[3].id}`}>{lines.length - 3} more</Link></>}</>;
}

function PayModal({ bill, today, onClose, onSaved }: { bill: any; today: string; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ paidOn: today, mode: '', note: '' });
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/bills/${bill.id}/paid`, { body: { ...v, proofId: proof?.id } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Mark as paid" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="calc"><div className="total"><span>{bill.supplier ?? bill.lines[0].name}<small>{bill.reference || `#${bill.serial}`} · {day(bill.bill_date)}</small></span><span>{money(bill.due)}</span></div></div>
        <div className="cols">
          <Field label="Paid on" required><input type="date" min={bill.bill_date} max={today} value={v.paidOn} onChange={(e) => setV({ ...v, paidOn: e.target.value })} /></Field>
          <Field label="Payment mode"><Select what="payment mode" empty="Not given" value={v.mode} onChange={(mode) => setV({ ...v, mode })} options={Object.entries(MODES).map(([value, label]) => ({ value, label }))} /></Field>
        </div>
        <Field label="Note" hint="such as a reference number"><input maxLength={300} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
        <ProofInput label="Proof of payment" value={proof} onChange={setProof} onBusy={setUploading} />
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || uploading}>{busy ? 'Saving…' : 'Mark as paid'}</button></div>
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
    <Modal title="Mark as unpaid again?" onClose={onClose}>
      <p>{money(bill.amount)} for {bill.supplier ?? bill.lines[0].name} will show as unpaid. Its payment date, note and proof are removed from the bill; the audit log keeps a record.</p>
      <Alert>{error}</Alert>
      <div className="actions"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>Mark as unpaid</button></div>
    </Modal>
  );
}
