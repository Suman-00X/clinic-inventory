'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState, type FormEvent } from 'react';
import BackLink from '@/components/BackLink';
import DayPicker from '@/components/DayPicker';
import Icon from '@/components/Icon';
import ProductPicker from '@/components/ProductPicker';
import QuickAdd, { type Kind } from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { toOptions } from '@/components/Select';
import { Alert, Field, Modal, ProofInput, RequiredNote, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { day, money, toPaise, toQty, uuid } from '@/lib/format';
import { useSession } from '@/lib/session';

type Line = { key: string; categoryId: string; materialId: string; qty: string; amount: string; expiry: string };
const blank = (o: Partial<Line> = {}): Line => ({ key: uuid(), categoryId: '', materialId: '', qty: '', amount: '', expiry: '', ...o });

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
  if (!meta) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <>
      <BackLink fallback="/stock" />
      <h1 className="form-title">Add expense</h1>
      {saved.length > 0 && <div className="saved" role="status"><span className="saved-icon"><Icon name="check" size={22} /></span><div><b>Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}</b><span><Link href="/bills">See what you are owed</Link>, or add another bill below.</span></div></div>}
      <BillForm key={round} meta={meta} reloadMeta={reload} product={round ? '' : params.get('product') ?? ''} onSaved={(e) => { setSaved(e); setRound(round + 1); void reload(); window.scrollTo(0, 0); }} />
    </>
  );
}

type Problem = { at: string; line?: string; text: string } | null;

function BillForm({ meta, reloadMeta, product, onSaved }: { meta: any; reloadMeta: () => Promise<void>; product: string; onSaved: (e: any[]) => void }) {
  const find = (id: string) => meta.materials.find((m: any) => String(m.id) === id);
  const category = (id: string) => meta.categories.find((c: any) => String(c.id) === id);
  const [f, setF] = useState({ date: meta.today as string, supplierId: '', note: '' });
  const [lines, setLines] = useState<Line[]>([blank(find(product) ? { materialId: product, categoryId: String(find(product).category_id) } : {})]);
  const [adding, setAdding] = useState<{ kind: Kind; line?: string; record?: any } | null>(null);
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState<Problem>(null);
  // One item is open at a time; the others fold into a line.
  const [open, setOpen] = useState(lines[0].key);
  const form = useRef<HTMLFormElement>(null);
  const [requestId] = useState(uuid);
  const text = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const edit = (key: string, patch: Partial<Line>) => { setProblem(null); setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); };

  const total = lines.reduce((s, l) => s + (toPaise(l.amount) ?? 0), 0);
  // An expense such as rent never enters the inventory, so it has no quantity and needs no supplier.
  const isOther = (l: Line) => category(l.categoryId)?.stocked === false;
  const supplierNeeded = !lines.every(isOther);

  /** The first thing missing, and the field it belongs to. */
  function check(): Problem {
    if (supplierNeeded && !f.supplierId) return { at: 'supplier', text: 'Choose who you paid' };
    if (!f.date) return { at: 'date', text: 'Choose the bill date' };
    for (const l of lines) {
      if (!l.materialId) return { at: 'product', line: l.key, text: l.categoryId ? 'Choose a product' : 'Choose a category, then a product' };
      if (!isOther(l) && !toQty(l.qty)) return { at: 'qty', line: l.key, text: 'Enter a quantity greater than 0' };
      if (!toPaise(l.amount)) return { at: 'amount', line: l.key, text: 'Enter the price' };
      if (!isOther(l) && find(l.materialId)?.track_expiry && !l.expiry) return { at: 'expiry', line: l.key, text: 'Enter the expiry date' };
    }
    return null;
  }
  const bad = (at: string, line?: string) => (problem?.at === at && problem.line === line ? problem.text : undefined);
  function submit(e: FormEvent) {
    e.preventDefault();
    const found = check();
    setProblem(found);
    if (!found) return setReview(true);
    if (found.line) setOpen(found.line);
    setTimeout(() => {
      const el = form.current?.querySelector('.field-error');
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.parentElement?.querySelector<HTMLElement>('input, .select-btn')?.focus({ preventScroll: true });
    }, 30);
  }
  function another() {
    const l = blank();
    setLines([...lines, l]);
    setOpen(l.key);
  }
  async function save() {
    setBusy(true);
    try {
      const body = {
        type: 'purchase', requestId, proofId: proof?.id, ...f, supplierId: f.supplierId || null,
        lines: lines.map((l) => (isOther(l) ? { materialId: l.materialId, amount: l.amount } : { materialId: l.materialId, qty: l.qty, amount: l.amount, expiry: l.expiry || null })),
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

  const supplier = meta.suppliers.find((x: any) => String(x.id) === f.supplierId);
  return (
    <>
      <form ref={form} className="entry-form" onSubmit={submit} noValidate>
        <div className="entry-main">
          <section className="card who-when">
            <Field label="Who did you pay?" required={supplierNeeded} error={bad('supplier')}><Select what="supplier" placeholder={supplierNeeded ? 'Choose a supplier' : 'No supplier'} empty={supplierNeeded ? undefined : 'No supplier'} value={f.supplierId} onChange={(v) => { setProblem(null); setF({ ...f, supplierId: v }); }} onNew={() => setAdding({ kind: 'supplier' })} options={toOptions(meta.suppliers.filter((x: any) => x.active))} /></Field>
            <DayPicker label="Bill date" today={meta.today} value={f.date} onChange={(date) => { setProblem(null); setF({ ...f, date }); }} error={bad('date')} />
          </section>

          {lines.map((l, i) => {
            const m = find(l.materialId), q = toQty(l.qty), a = toPaise(l.amount);
            const other = isOther(l);
            const each = m && !other && q && a ? Math.round(a / q) : null;
            const last = each !== null && m.last_price ? each - m.last_price : null;
            const remove = lines.length > 1 && <button type="button" className="link bad" onClick={() => { const rest = lines.filter((x) => x.key !== l.key); setLines(rest); if (open === l.key) setOpen(rest.at(-1)!.key); }}>Remove</button>;
            if (open !== l.key) return (
              <section className="card folded" key={l.key}>
                <button type="button" className="folded-open" onClick={() => setOpen(l.key)}><span className="item-no">{i + 1}</span><span><b>{m?.name ?? 'Item not finished'}</b><small>{!other && l.qty ? `${l.qty} ${m?.unit ?? ''}` : category(l.categoryId)?.name ?? 'Tap to continue'}</small></span><strong>{money(a ?? 0)}</strong></button>{remove}
              </section>
            );
            return (
              <section className="card item" key={l.key}>
                <div className="item-head"><h2>{lines.length > 1 ? `Item ${i + 1}` : 'What did you buy?'}</h2>{remove}</div>
                <ProductPicker categories={meta.categories.filter((c: any) => c.active)} category={l.categoryId} value={l.materialId} error={bad('product', l.key)}
                  products={meta.materials.filter((x: any) => x.active && String(x.category_id) === l.categoryId)}
                  onCategory={(v) => edit(l.key, { categoryId: v, materialId: '' })} onProduct={(v) => edit(l.key, { materialId: v })}
                  onNewCategory={() => setAdding({ kind: 'category', line: l.key })} onNewProduct={() => setAdding({ kind: 'product', line: l.key, record: { category_id: l.categoryId } })} />
                {m && (
                  <div className="numbers">
                    {!other && <Field label="Quantity" required error={bad('qty', l.key)}><span className="with-unit"><input className="big" inputMode="decimal" placeholder="0" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /><i>{m.unit}</i></span></Field>}
                    <Field label={other ? 'Price' : 'Total price'} required error={bad('amount', l.key)}><span className="rupee"><input className="big" inputMode="decimal" placeholder="0" value={l.amount} onChange={(e) => edit(l.key, { amount: e.target.value })} /></span></Field>
                    {!other && <Field label="Expiry date" required={m.track_expiry} hint={m.track_expiry ? undefined : 'optional'} error={bad('expiry', l.key)}><input type="date" value={l.expiry} onChange={(e) => edit(l.key, { expiry: e.target.value })} /></Field>}
                  </div>
                )}
                {each !== null && (
                  <p className={`price-note ${!last ? '' : last > 0 ? 'up' : 'down'}`}>
                    <b>{money(each)} per {m.unit}</b>
                    <span>{last === null ? 'First time bought' : !last ? 'Same price as last time' : `${last > 0 ? '▲' : '▼'} ${money(Math.abs(last))} ${last > 0 ? 'more' : 'less'} than on ${day(m.last_bought)}`}</span>
                  </p>
                )}
              </section>
            );
          })}
          <button type="button" className="btn add-line" disabled={lines.length >= 50} onClick={another}><Icon name="plus" size={18} />Add another item to this bill</button>
        </div>

        <aside className="slip">
          <div className="slip-paper">
            <div className="slip-head"><small>Bill from</small><b>{supplier?.name ?? (supplierNeeded ? 'Choose a supplier' : 'No supplier')}</b><small>{f.date ? day(f.date) : 'No date'}</small></div>
            <ul>{lines.map((l) => <li key={l.key} className={l.materialId ? '' : 'is-empty'}><span>{find(l.materialId)?.name || 'Your item will show here'}{!isOther(l) && l.qty && l.materialId && <small>{l.qty} {find(l.materialId)?.unit}</small>}</span><b>{l.amount ? money(toPaise(l.amount) ?? 0) : ''}</b></li>)}</ul>
            <div className="slip-total"><span>Total</span><strong>{money(total)}</strong></div>
          </div>
          <div className="card extras">
            <ProofInput label="Bill photo" value={proof} onChange={setProof} onBusy={setUploading} />
            <Field label="Note" hint="optional"><textarea rows={2} maxLength={500} {...text('note')} /></Field>
          </div>
          <div className="act">
            <div className="act-sum"><small>Total</small><b>{money(total)}</b></div>
            <button className="btn primary" disabled={uploading}>{uploading ? 'Uploading…' : 'Review and save'}</button>
          </div>
          <Alert>{error}</Alert>
          <RequiredNote />
        </aside>
      </form>
      {adding && <QuickAdd kind={adding.kind} meta={meta} record={adding.record} onClose={() => setAdding(null)} onSaved={added} />}
      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">
            {lines.map((l) => <div key={l.key}><span>{find(l.materialId)?.name}{!isOther(l) && `, ${l.qty} ${find(l.materialId)?.unit}`}{isOther(l) && <small>Not in the inventory</small>}</span><span>{money(toPaise(l.amount) ?? 0)}</span></div>)}
            <div className="total"><span>Total</span><span>{money(total)}</span></div>
          </div>
          <p className="muted small">{day(f.date)}{proof ? ' · Proof attached' : ' · No proof attached'} · The admin pays you back; see Bills</p>
          <p className="note">Once saved, this can't be edited. A mistake is fixed with a correction under it, and the admin is told.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
