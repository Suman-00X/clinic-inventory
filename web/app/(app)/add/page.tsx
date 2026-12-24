'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import Icon from '@/components/Icon';
import QuickAdd, { type Kind } from '@/components/QuickAdd';
import Select, { toOptions } from '@/components/Select';
import { Alert, Field, Modal, ProofInput, RequiredNote, Star, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { day, money, toPaise, toQty, uuid } from '@/lib/format';
import { useSession } from '@/lib/session';

type Line = { key: string; other: boolean; categoryId: string; materialId: string; item: string; qty: string; amount: string; batchNo: string; expiry: string };
const blank = (o: Partial<Line> = {}): Line => ({ key: uuid(), other: false, categoryId: '', materialId: '', item: '', qty: '', amount: '', batchNo: '', expiry: '', ...o });

export default function AddPage() {
  return <Suspense><Add /></Suspense>;
}

function Add() {
  const { can } = useSession();
  const params = useSearchParams();
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ id: number; serial: number }[]>([]);
  const { data: meta, error, reload } = useApi('/meta');
  if (!can.purchase) return <Alert>You don't have permission to add expenses.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <header className="hero add"><span className="hero-icon"><Icon name="plus" size={28} /></span><div><h1>Add expense</h1><p>Record a bill for products, repairs, rent or anything else you paid for.</p></div></header>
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

  const total = lines.reduce((s, l) => s + (toPaise(l.amount) ?? 0), 0);
  const proofNeeded = lines.some((l) => category(l.categoryId)?.proof_required);
  const supplierNeeded = !lines.every((l) => l.other);

  function check(): string {
    if (supplierNeeded && !f.supplierId) return 'Choose a supplier';
    for (const [i, l] of lines.entries()) {
      const at = lines.length > 1 ? ` in item ${i + 1}` : '';
      if (!l.other && !l.materialId) return `Choose a product${at}`;
      if (!l.categoryId) return `Choose a category${at}`;
      if (l.other && !l.item.trim()) return `Enter what it was for${at}`;
      if (!l.other && !toQty(l.qty)) return `Enter a valid quantity${at}`;
      if (!toPaise(l.amount)) return `Enter a valid price${at}`;
      if (!l.other && find(l.materialId)?.track_expiry && !l.expiry) return `Enter the expiry date${at}`;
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
        lines: lines.map((l) => (l.other ? { categoryId: l.categoryId, item: l.item, amount: l.amount } : { materialId: l.materialId, qty: l.qty, amount: l.amount, batchNo: l.batchNo, expiry: l.expiry || null })),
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
    if (kind === 'category') edit(line!, { categoryId: String(row.id), other: !row.stocked, materialId: '' });
    if (kind === 'product') edit(line!, { materialId: String(row.id), categoryId: String(row.category_id) });
    setAdding(null);
  }

  const supplier = meta.suppliers.find((x: any) => String(x.id) === f.supplierId);
  return (
    <>
      <form className="entry-form" onSubmit={submit} noValidate>
        <div>
          <section className="card step"><h2><span className="step-no">1</span>Who did you pay?</h2>
            <div className="cols">
              <Field label="Supplier" required={supplierNeeded}><Select what="supplier" placeholder={supplierNeeded ? 'Choose a supplier' : 'None'} empty={supplierNeeded ? undefined : 'None'} value={f.supplierId} onChange={(v) => setF({ ...f, supplierId: v })} onNew={() => setAdding({ kind: 'supplier' })} options={toOptions(meta.suppliers.filter((x: any) => x.active))} /></Field>
              <Field label="Bill date" required><input type="date" max={meta.today} {...text('date')} /></Field>
              <Field label="Bill number"><input maxLength={60} placeholder="As printed on the bill" {...text('reference')} /></Field>
            </div>
          </section>

          <section className="card step"><h2><span className="step-no">2</span>What did you buy?</h2>
            {lines.map((l, i) => {
              const m = find(l.materialId), q = toQty(l.qty), a = toPaise(l.amount);
              const each = m && q && a ? Math.round(a / q) : null;
              const up = each !== null && m.last_price && each > m.last_price;
              return (
                <div className={`line ${l.other ? 'is-other' : ''}`} key={l.key}>
                  <div className="line-head"><b>Item {i + 1}</b>{lines.length > 1 && <button type="button" className="link bad" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>Remove</button>}</div>
                  <div className="choice" role="group" aria-label="Kind of expense">
                    <button type="button" aria-pressed={!l.other} onClick={() => l.other && edit(l.key, { other: false, categoryId: '' })}><Icon name="box" size={24} /><span><b>Product</b><small>Goes into the inventory</small></span></button>
                    <button type="button" aria-pressed={l.other} onClick={() => !l.other && edit(l.key, { other: true, categoryId: '', materialId: '' })}><Icon name="tool" size={24} /><span><b>Other expense</b><small>Repairs, rent, bills</small></span></button>
                  </div>
                  <div className="cols">
                    {!l.other && <Field label="Product" required>
                      <Select what="product" placeholder="Search or add a product" value={l.materialId} onChange={(v) => edit(l.key, { materialId: v, categoryId: String(find(v).category_id) })} onNew={() => setAdding({ kind: 'product', line: l.key, record: { category_id: l.categoryId } })}
                        options={meta.materials.filter((x: any) => x.active && (!l.categoryId || String(x.category_id) === l.categoryId)).map((x: any) => ({ value: String(x.id), label: x.name, note: x.last_price ? `Last ${money(x.last_price)} per ${x.unit}` : `Per ${x.unit}` }))} />
                    </Field>}
                    <Field label="Category" required>
                      <Select what="category" placeholder="Choose a category" value={l.categoryId} onChange={(v) => edit(l.key, { categoryId: v, ...(String(m?.category_id) !== v && { materialId: '' }) })} onNew={() => setAdding({ kind: 'category', line: l.key, record: { stocked: !l.other } })}
                        empty={l.other ? undefined : 'All categories'} options={toOptions(meta.categories.filter((c: any) => c.active && c.stocked === !l.other))} />
                    </Field>
                    {l.other && <Field label="What was it for?" required><input maxLength={120} placeholder="e.g. Fridge repair" value={l.item} onChange={(e) => edit(l.key, { item: e.target.value })} /></Field>}
                  </div>
                  <div className="cols">
                    {!l.other && <Field label={`Quantity${m ? ` (${m.unit})` : ''}`} required><input className="big" inputMode="decimal" placeholder="0" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></Field>}
                    <Field label={l.other ? 'Price' : 'Total price'} required><span className="rupee"><input className="big" inputMode="decimal" placeholder="0" value={l.amount} onChange={(e) => edit(l.key, { amount: e.target.value })} /></span></Field>
                  </div>
                  {m && (each !== null || m.last_price) && (
                    <p className={`price-note ${each === null || !m.last_price || each === m.last_price ? '' : up ? 'up' : 'down'}`}>
                      {each !== null && <b>{money(each)} per {m.unit}</b>}
                      <span>{!m.last_price ? 'First time bought' : each === null ? `Last bought at ${money(m.last_price)} per ${m.unit}` : each === m.last_price ? 'Same price as last time' : `${up ? '▲' : '▼'} ${money(Math.abs(each - m.last_price))} ${up ? 'more' : 'less'} than on ${day(m.last_bought)}`}</span>
                    </p>
                  )}
                  {!l.other && <div className="cols">
                    <Field label="Expiry date" required={m?.track_expiry}><input type="date" value={l.expiry} onChange={(e) => edit(l.key, { expiry: e.target.value })} /></Field>
                    <Field label="Batch number"><input maxLength={60} value={l.batchNo} onChange={(e) => edit(l.key, { batchNo: e.target.value })} /></Field>
                  </div>}
                </div>
              );
            })}
            <button type="button" className="btn add-line" disabled={lines.length >= 50} onClick={() => setLines([...lines, blank()])}><Icon name="plus" size={18} />Add another item</button>
          </section>

          <section className="card step"><h2><span className="step-no">3</span>Attach the bill{proofNeeded && <Star />}</h2>
            <ProofInput label="Bill" value={proof} onChange={setProof} onBusy={setUploading} required={proofNeeded} />
            <Field label="Notes"><textarea rows={2} maxLength={500} placeholder="Anything worth remembering" {...text('note')} /></Field>
          </section>
        </div>

        <aside className="summary">
          <div className="summary-total"><span>Total</span><strong>{money(total)}</strong><span>{supplier?.name ?? 'No supplier yet'} · {day(f.date)}</span></div>
          <ul>{lines.map((l) => <li key={l.key}><span>{(l.other ? l.item : find(l.materialId)?.name) || 'Item not chosen yet'}{!l.other && l.qty && <small>{l.qty} {find(l.materialId)?.unit}</small>}</span><b>{money(toPaise(l.amount) ?? 0)}</b></li>)}</ul>
          <Alert>{error}</Alert>
          <button className="btn primary wide-btn" disabled={uploading}>{uploading ? 'Uploading the bill…' : 'Check and save'}</button>
          <RequiredNote />
        </aside>
      </form>
      {adding && <QuickAdd kind={adding.kind} meta={meta} record={adding.record} onClose={() => setAdding(null)} onSaved={added} />}
      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">
            {lines.map((l) => <div key={l.key}><span>{l.other ? l.item : `${find(l.materialId)?.name}, ${l.qty} ${find(l.materialId)?.unit}`}{l.other && <small>Not in the inventory</small>}</span><span>{money(toPaise(l.amount) ?? 0)}</span></div>)}
            <div className="total"><span>Total</span><span>{money(total)}</span></div>
          </div>
          <p className="muted small">{day(f.date)}{proof ? ' · Proof attached' : ' · No proof attached'} · Unpaid until marked as paid in Bills</p>
          <p className="note">Once saved, this can't be edited. A mistake can only be reversed, and the admin is told.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
