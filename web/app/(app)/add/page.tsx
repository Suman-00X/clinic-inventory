'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import QuickAdd, { PickOrAdd, type Kind } from '@/components/QuickAdd';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { day, money, toPaise, toQty, uuid } from '@/lib/format';
import { useSession } from '@/lib/session';

type Line = { key: string; categoryId: string; materialId: string; item: string; qty: string; amount: string; batchNo: string; expiry: string };
const blank = (o: Partial<Line> = {}): Line => ({ key: uuid(), categoryId: '', materialId: '', item: '', qty: '', amount: '', batchNo: '', expiry: '', ...o });

export default function AddPage() {
  return <Suspense><Add /></Suspense>;
}

function Add() {
  const { can } = useSession();
  const params = useSearchParams();
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ id: number; serial: number }[]>([]);
  const { data: meta, error, reload } = useApi('/meta');
  if (!can.purchase) return <Alert>You don't have permission to add products.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <div className="head"><h1>Add product</h1></div>
      <p className="muted">Record a bill: products that go into the inventory, or other costs such as repairs and rent.</p>
      {saved.length > 0 && <p className="done" role="status">Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}. <Link href="/bills">See unpaid bills</Link></p>}
      <BillForm key={round} meta={meta} reloadMeta={reload} product={round ? '' : params.get('product') ?? ''} onSaved={(e) => { setSaved(e); setRound(round + 1); void reload(); window.scrollTo(0, 0); }} />
    </>
  );
}

function BillForm({ meta, reloadMeta, product, onSaved }: { meta: any; reloadMeta: () => Promise<void>; product: string; onSaved: (e: any[]) => void }) {
  const find = (id: string) => meta.materials.find((m: any) => String(m.id) === id);
  const category = (id: string) => meta.categories.find((c: any) => String(c.id) === id);
  const [f, setF] = useState({ date: meta.today as string, supplierId: '', reference: '', note: '' });
  const [lines, setLines] = useState<Line[]>([blank(find(product) ? { materialId: product, categoryId: String(find(product).category_id) } : {})]);
  const [adding, setAdding] = useState<{ kind: Kind; line?: string; record?: any } | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);
  const text = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const edit = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const isOther = (l: Line) => category(l.categoryId)?.stocked === false;
  const total = lines.reduce((s, l) => s + (toPaise(l.amount) ?? 0), 0);
  const proofNeeded = lines.some((l) => category(l.categoryId)?.proof_required);
  const supplierNeeded = !lines.every(isOther);

  function check(): string {
    if (supplierNeeded && !f.supplierId) return 'Choose a supplier';
    for (const [i, l] of lines.entries()) {
      const at = lines.length > 1 ? ` in item ${i + 1}` : '';
      if (!l.categoryId) return `Choose a category${at}`;
      if (isOther(l) ? !l.item.trim() : !l.materialId) return isOther(l) ? `Enter what it was for${at}` : `Choose a product${at}`;
      if (!isOther(l) && !toQty(l.qty)) return `Enter a valid quantity${at}`;
      if (!toPaise(l.amount)) return `Enter a valid price${at}`;
      if (!isOther(l) && find(l.materialId)?.track_expiry && !l.expiry) return `Enter the expiry date${at}`;
    }
    return proofNeeded && !proof ? 'Attach the bill photo or PDF' : '';
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    const msg = check();
    setError(msg);
    if (!msg) setReview(true);
  }
  async function save() {
    setBusy(true);
    try {
      const body = {
        type: 'purchase', requestId, proofId: proof?.id, ...f, supplierId: f.supplierId || null,
        lines: lines.map((l) => (isOther(l) ? { categoryId: l.categoryId, item: l.item, amount: l.amount } : { materialId: l.materialId, qty: l.qty, amount: l.amount, batchNo: l.batchNo, expiry: l.expiry || null })),
      };
      onSaved((await api('/entries', { body })).entries);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
      setBusy(false);
    }
  }
  async function added(row: any) {
    const { kind, line } = adding!;
    await reloadMeta();
    if (kind === 'supplier') setF((o) => ({ ...o, supplierId: String(row.id) }));
    if (kind === 'category') edit(line!, { categoryId: String(row.id), materialId: '' });
    if (kind === 'product') edit(line!, { materialId: String(row.id), categoryId: String(row.category_id) });
    setAdding(null);
  }

  return (
    <>
      <form className="card form" onSubmit={submit} noValidate>
        <div className="cols">
          <Field label="Date"><input type="date" max={meta.today} {...text('date')} /></Field>
          <Field label="Supplier" hint={!supplierNeeded && 'optional'}>
            <PickOrAdd what="supplier" value={f.supplierId} onChange={(v) => setF({ ...f, supplierId: v })} onNew={() => setAdding({ kind: 'supplier' })} options={meta.suppliers.filter((s: any) => s.active).map((s: any) => [s.id, s.name])} />
          </Field>
          <Field label="Bill number" hint="optional"><input maxLength={60} {...text('reference')} /></Field>
        </div>
        {lines.map((l, i) => {
          const m = find(l.materialId), other = isOther(l), q = toQty(l.qty), a = toPaise(l.amount);
          const each = m && q && a ? Math.round(a / q) : null;
          return (
            <div className="line" key={l.key}>
              <div className="line-head"><b>Item {i + 1}</b>{lines.length > 1 && <button type="button" className="link" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>Remove</button>}</div>
              <div className="cols">
                <Field label="Category">
                  <select value={l.categoryId} onChange={(e) => (e.target.value === '__new' ? setAdding({ kind: 'category', line: l.key }) : edit(l.key, { categoryId: e.target.value, materialId: '' }))}>
                    <option value="">Choose…</option><option value="__new">+ Add new category…</option>
                    {[true, false].map((stocked) => <optgroup key={String(stocked)} label={stocked ? 'Goes into the inventory' : 'Other costs, not in the inventory'}>{meta.categories.filter((c: any) => c.active && c.stocked === stocked).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
                  </select>
                </Field>
                {other ? <Field label="What it was for"><input maxLength={120} placeholder="e.g. Fridge repair" value={l.item} onChange={(e) => edit(l.key, { item: e.target.value })} /></Field> : (
                  <Field label="Product">
                    <PickOrAdd what="product" value={l.materialId} onChange={(v) => edit(l.key, { materialId: v, ...(find(v) && { categoryId: String(find(v).category_id) }) })} onNew={() => setAdding({ kind: 'product', line: l.key, record: { category_id: l.categoryId } })}
                      options={meta.materials.filter((x: any) => x.active && (!l.categoryId || String(x.category_id) === l.categoryId)).map((x: any) => [x.id, x.name])} />
                  </Field>
                )}
              </div>
              <div className="cols">
                {!other && <Field label={`Quantity${m ? ` (${m.unit})` : ''}`}><input inputMode="decimal" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></Field>}
                <Field label={other ? 'Price (₹)' : 'Total price (₹)'}><input inputMode="decimal" value={l.amount} onChange={(e) => edit(l.key, { amount: e.target.value })} /></Field>
                {!other && <Field label="Batch number" hint="optional"><input maxLength={60} value={l.batchNo} onChange={(e) => edit(l.key, { batchNo: e.target.value })} /></Field>}
                {!other && <Field label="Expiry date" hint={!m?.track_expiry && 'optional'}><input type="date" value={l.expiry} onChange={(e) => edit(l.key, { expiry: e.target.value })} /></Field>}
              </div>
              {m && (each !== null || m.last_price) && (
                <p className="small muted">{each !== null && <b>{money(each)} per {m.unit}. </b>}{m.last_price ? <>Last bought at {money(m.last_price)} on {day(m.last_bought)}{each !== null && each !== m.last_price && <> <span className={`tag ${each > m.last_price ? 'b' : 'g'}`}>{each > m.last_price ? '▲ Higher' : '▼ Lower'}</span></>}</> : 'First time bought.'}</p>
              )}
            </div>
          );
        })}
        <div className="head"><button type="button" className="btn" disabled={lines.length >= 50} onClick={() => setLines([...lines, blank()])}>+ Add another item</button><b>Total {money(total)}</b></div>
        <Field label="Notes" hint="optional"><textarea rows={2} maxLength={500} {...text('note')} /></Field>
        <ProofInput value={proof} onChange={setProof} onBusy={setUploading} required={proofNeeded} />
        <Alert>{error}</Alert>
        <div className="actions"><button className="btn primary" disabled={uploading}>Review</button></div>
      </form>
      {adding && <QuickAdd kind={adding.kind} meta={meta} record={adding.record} onClose={() => setAdding(null)} onSaved={added} />}
      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">
            {lines.map((l) => <div key={l.key}><span>{isOther(l) ? l.item : `${find(l.materialId)?.name}, ${l.qty} ${find(l.materialId)?.unit}`}{isOther(l) && <small>Not in the inventory</small>}</span><span>{money(toPaise(l.amount) ?? 0)}</span></div>)}
            <div className="total"><span>Total</span><span>{money(total)}</span></div>
          </div>
          <p className="muted small">{day(f.date)}{proof ? ' · Proof attached' : ' · No proof attached'} · Unpaid until marked as paid in Bills</p>
          <p className="note">Entries are permanent. Mistakes are fixed later with a reversal or correction.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
