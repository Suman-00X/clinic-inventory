'use client';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import AdjustModal from '@/components/AdjustModal';
import Icon from '@/components/Icon';
import Calculation from '@/components/Calculation';
import Loading from '@/components/Loader';
import { Alert, ProofThumb } from '@/components/ui';
import { useApi } from '@/lib/api';
import { MODES, dateTime, day, isPriced, kindOf, money, nameOf } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function EntryPage() {
  return <Suspense><Entry /></Suspense>;
}

function Entry() {
  const target = useSearchParams().get('adj');
  const { id } = useParams<{ id: string }>();
  const { can, user } = useSession();
  const { data, error, reload } = useApi(`/entries/${id}`);
  const [adjusting, setAdjusting] = useState(false);
  const [done, setDone] = useState('');
  // From an alert: bring the reversal into view.
  useEffect(() => { if (data && target) document.getElementById(`adj-${target}`)?.scrollIntoView({ block: 'center' }); }, [Boolean(data), target]);
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;
  const may = can.admin || data.entry.created_by === user.id;
  const { entry: e, adjustments, related, bill, proofTypes, permission, pricedByUser } = data;
  const proofs = [
    ...(e.proof_id ? [{ id: e.proof_id, label: 'Bill' }] : []),
    ...adjustments.filter((a: any) => a.proof_id).map((a: any) => ({ id: a.proof_id, label: `#${e.serial}.${a.seq}` })),
  ];
  const to = (href: string, label: string) => label && <Link href={href}>{label}</Link>;
  const facts: [string, ReactNode][] = [
    ['Date', day(e.entry_date)], ['Product', e.material_id && to(e.qty !== null ? `/products/${e.material_id}` : `/entries?material=${e.material_id}`, e.material)], ['Category', to(`/entries?category=${e.category_id}`, e.category)], ['Supplier', to(`/entries?supplier=${e.supplier_id}`, e.supplier)],
    [e.type === 'use' ? 'Used by' : 'Paid to', e.party && to(`/entries?q=${encodeURIComponent(e.party)}`, e.party)],
    ['Batch', e.batch_no], ['Expiry', e.expiry && day(e.expiry)], ['Bill number', e.reference],
    ['Payment mode', e.payment_mode && MODES[e.payment_mode as keyof typeof MODES]], ['Note', e.note], ['Entered by', <>{to(`/entries?by=${e.created_by}`, e.created_by_name)}, {dateTime(e.created_at)}</>],
  ];
  return (
    <>
      <p><Link href="/entries">‹ All transactions</Link></p>
      <div className="head">
        <div><span className="muted">#{e.serial} · {kindOf(e)}{bill && (bill.due > 0 ? ' · Not paid back yet' : bill.paid_on ? ` · Paid back ${day(bill.paid_on)}` : '')}</span><h1>{nameOf(e)}</h1></div>
        {can[permission] && may && e.type !== 'payment' && <button className="btn" onClick={() => { setDone(''); setAdjusting(true); }}><Icon name="undo" size={18} />Reverse / correct</button>}
      </div>
      {done && <p className="done" role="status">{done} saved.</p>}
      <section className="card"><h2>Calculation</h2>
        <Calculation entry={e} adjustments={adjustments} highlight={target} />
        <p className="muted small">Saved transactions can't be edited or deleted. If something is wrong, {may ? 'you' : `only ${e.created_by_name}, who added it, or an admin`} can add a reversal (−) or correction (+) under it.</p>
      </section>
      <div className="grid2">
        <section className="card"><h2>Details</h2>
          <dl>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd className="pre">{v}</dd></div>)}</dl>
        </section>
        <section className="card"><h2>Proof</h2>
          {proofs.length ? <div className="row">{proofs.map((p) => <figure key={p.id} style={{ margin: 0 }}><ProofThumb proof={{ id: p.id, mime: proofTypes[p.id] }} /><figcaption className="muted small">{p.label}</figcaption></figure>)}</div> : <p className="muted">No proof attached.</p>}
          {related.length > 0 && <><h2 style={{ marginTop: '1.2rem' }}>{bill ? 'On the same bill' : 'Saved together'}</h2><ul className="plain">{related.map((r: any) => <li key={r.id}><Link href={`/entries/${r.id}`}>#{r.serial} {r.material}</Link>{isPriced(e) && <span>{money(r.net_amount)}</span>}</li>)}</ul></>}
          {bill && <p className="small" style={{ marginTop: '.8rem' }}><Link href={`/bills?status=${bill.due > 0 ? 'unpaid' : 'paid'}&by=${e.created_by}`}>Bill total {money(bill.amount)}{bill.due > 0 ? `, ${money(bill.due)} to pay back to ${e.created_by_name}` : ', paid back'}</Link></p>}
        </section>
      </div>
      {adjusting && <AdjustModal entry={e} pricedByUser={pricedByUser} onClose={() => setAdjusting(false)} onSaved={(r) => { setAdjusting(false); setDone(r.label); void reload(); }} />}
    </>
  );
}
