'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useRef, useState, type FormEvent } from 'react';
import BackLink from '@/components/BackLink';
import DayPicker from '@/components/DayPicker';
import Icon from '@/components/Icon';
import ProductPicker from '@/components/ProductPicker';
import QuickAdd from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import { Alert, Field, Modal, ProofInput, RequiredNote, Star, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { useUnselect } from '@/lib/unselect';
import { day, num, toQty, uuid } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function UsePage() {
  return <Suspense><Use /></Suspense>;
}

function Use() {
  const { can } = useSession();
  const params = useSearchParams();
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ id: number; serial: number }[]>([]);
  const { data: meta, error, reload } = useApi('/meta');
  if (!can.use) return <Alert>You don't have permission to take products out.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <Loading />;
  return (
    <>
      <BackLink fallback="/stock" />
      <h1 className="form-title">Take out</h1>
      {saved.length > 0 && <div className="saved" role="status"><span className="saved-icon"><Icon name="check" size={22} /></span><div><b>Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}</b><span>The inventory is updated. Take out something else below.</span></div></div>}
      <UseForm key={round} meta={meta} reloadMeta={reload} product={round ? '' : params.get('product') ?? ''} onSaved={(e) => { setSaved(e); setRound(round + 1); window.scrollTo(0, 0); }} />
    </>
  );
}

function UseForm({ meta, reloadMeta, product, onSaved }: { meta: any; reloadMeta: () => Promise<void>; product: string; onSaved: (e: any[]) => void }) {
  const [f, setF] = useState({ date: meta.today as string, materialId: product, qty: '', reasonId: String(meta.reasons.find((r: any) => r.active)?.id ?? '') , note: '' });
  const [category, setCategory] = useState(String(meta.materials.find((x: any) => String(x.id) === product)?.category_id ?? ''));
  const [adding, setAdding] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [problem, setProblem] = useState<{ at: string; text: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const tap = useUnselect();
  const [requestId] = useState(uuid);
  const set = (patch: Partial<typeof f>) => { setError(''); setProblem(null); setF((o) => ({ ...o, ...patch })); };
  const { data: stock } = useApi<any[]>('/stock');
  const { data: lots, loading } = useApi<any[]>(f.materialId ? `/stock/${f.materialId}/lots` : null);
  const m = meta.materials.find((x: any) => String(x.id) === f.materialId);
  const reason = meta.reasons.find((r: any) => String(r.id) === f.reasonId);
  const usable = (loading ? [] : lots ?? []).filter((l) => l.received <= (f.date || meta.today) && (reason?.allow_expired || !l.expiry || l.expiry >= (f.date || meta.today)));
  const available = usable.reduce((s, l) => s + l.on_hand, 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = toQty(f.qty);
    const found = !f.materialId ? { at: 'product', text: category ? 'Choose a product' : 'Choose a category, then a product' }
      : !q ? { at: 'qty', text: 'Enter a quantity greater than 0' }
      : !f.reasonId ? { at: 'reason', text: 'Choose a reason' }
      : !f.date ? { at: 'date', text: 'Choose a date' }
      : q > available ? { at: 'qty', text: `Only ${num(available)} ${m.unit} available` } : null;
    setProblem(found);
    if (!found) return setReview(true);
    setTimeout(() => form.current?.querySelector('.field-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30);
  }
  async function save() {
    setBusy(true);
    try {
      onSaved((await api('/entries', { body: { type: 'use', requestId, proofId: proof?.id, ...f } })).entries);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
      setBusy(false);
    }
  }

  const taking = toQty(f.qty) ?? 0;
  const left = available - taking;
  const put = (n: number) => set({ qty: String(Math.max(0, Math.min(available, Math.round(n * 1000) / 1000))) });
  const bad = (at: string) => (problem?.at === at ? problem.text : undefined);
  const inStock = (stock ?? []).filter((x) => x.active || x.on_hand > 0);
  const low = m && left >= 0 && m.min_stock > 0 && left <= m.min_stock;
  const share = (n: number) => `${available ? Math.max(0, Math.min(100, (n / available) * 100)) : 0}%`;
  return (
    <>
      <form ref={form} className="entry-form" onSubmit={submit} noValidate>
        <div className="entry-main">
          <section className="card item">
            <div className="item-head"><h2>What are you taking?</h2></div>
            {!stock ? <Loading rows /> : (
              <ProductPicker categories={meta.categories.filter((c: any) => c.stocked && inStock.some((x) => x.category_id === c.id))} category={category} value={f.materialId} error={bad('product')}
                products={inStock.filter((x) => String(x.category_id) === category).map((x) => ({ id: x.id, name: x.name, disabled: x.on_hand <= 0, tone: x.on_hand <= 0 ? 'none' as const : x.min_stock > 0 && x.on_hand - x.expired <= x.min_stock ? 'low' as const : undefined, note: x.on_hand > 0 ? `${num(x.on_hand)} ${x.unit} in stock` : 'Out of stock' }))}
                onCategory={(v) => { setCategory(v); set({ materialId: '', qty: '' }); }} onProduct={(v) => set({ materialId: v, qty: v ? '1' : '' })} />
            )}
            {m && (
              <div className={`count field ${bad('qty') ? 'has-error' : ''}`}>
                <span className="label" id="qty-label">How many?<Star /> <span className="muted">{loading ? 'checking stock…' : `up to ${num(available)} ${m.unit}`}</span></span>
                <div className="stepper"><button type="button" className="btn" aria-label="One less" disabled={taking <= 0} onClick={() => put(taking - 1)}>−</button>
                  <span className="with-unit"><input className="big" aria-labelledby="qty-label" inputMode="decimal" placeholder="0" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /><i>{m.unit}</i></span>
                  <button type="button" className="btn" aria-label="One more" disabled={taking >= available} onClick={() => put(taking + 1)}>+</button></div>
                <div className="quick" role="group" aria-label="Quick quantities">{[5, 10, 20].filter((n) => n < available).map((n) => <button type="button" key={n} className="chip" aria-pressed={taking === n} onClick={() => tap(`q${n}`, taking === n, () => set({ qty: '' }), () => put(n))}>{n}</button>)}{available > 0 && <button type="button" className="chip" aria-pressed={taking === available} onClick={() => tap('all', taking === available, () => set({ qty: '' }), () => put(available))}>All {num(available)}</button>}</div>
                {bad('qty') && <p className="field-error" role="alert">{bad('qty')}</p>}
              </div>
            )}
          </section>
          <section className="card item">
            <div className="field"><span className="label">Why?<Star /></span>
              <div className="reasons" role="group" aria-label="Reason">
                {meta.reasons.filter((r: any) => r.active).map((r: any) => <button type="button" key={r.id} className="cat" aria-pressed={f.reasonId === String(r.id)} title={f.reasonId === String(r.id) ? 'Double-click to unselect' : undefined} onClick={() => tap(`r${r.id}`, f.reasonId === String(r.id), () => set({ reasonId: '' }), () => set({ reasonId: String(r.id) }))}><Icon name={/wast|damag|expir|broke/i.test(r.name) ? 'x' : /use/i.test(r.name) ? 'check' : 'out'} size={18} />{r.name}</button>)}
                <button type="button" className="cat dashed" onClick={() => setAdding(true)}><Icon name="plus" size={18} />New reason</button>
              </div>
              {bad('reason') && <p className="field-error" role="alert">{bad('reason')}</p>}
            </div>
            <DayPicker label="Date" today={meta.today} value={f.date} onChange={(date) => set({ date })} error={bad('date')} />
          </section>
        </div>
        <aside className="slip">
          <div className="card shelf">
            <small>{m?.name ?? 'Inventory after this'}</small>
            <strong className={left < 0 ? 'bad' : ''}>{m ? (loading ? '…' : num(Math.max(0, left))) : '0'}<i>{m?.unit}</i></strong>
            <span className="muted">{m ? 'left on the shelf after this' : 'Choose a product to see its stock'}</span>
            <div className={`gauge ${low ? 'low' : ''}`} role="img" aria-label={m && !loading ? `${num(Math.max(0, left))} of ${num(available)} ${m.unit} left` : 'No product chosen'}><div className="gauge-left" style={{ width: m && !loading ? share(left) : '0%' }} /><div className="gauge-out" style={{ width: m && !loading ? share(taking) : '0%' }} /></div>
            {m && !loading && <ul><li><span>In stock now</span><b>{num(available)}</b></li><li><span>Taking out</span><b>−{num(taking)}</b></li></ul>}
            {low && <p className="price-note up"><span>⚠ At or below the low-stock level of {num(m.min_stock)}</span></p>}
          </div>
          <div className="card extras">
            <Field label="Note" hint="optional"><textarea rows={2} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
            <ProofInput label="Proof" value={proof} onChange={setProof} onBusy={setUploading} />
          </div>
          <div className="act">
            <div className="act-sum"><small>Taking out</small><b>{m ? `${num(taking)} ${m.unit}` : 'Nothing yet'}</b></div>
            <button className="btn primary" disabled={uploading || loading}>{uploading ? 'Uploading…' : 'Review and save'}</button>
          </div>
          <Alert>{error}</Alert>
          <RequiredNote />
        </aside>
      </form>
      {adding && <QuickAdd kind="reason" meta={meta} onClose={() => setAdding(false)} onSaved={async (r) => { await reloadMeta(); set({ reasonId: String(r.id) }); setAdding(false); }} />}
      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">
            <div><span>In stock now</span><span>{num((lots ?? []).reduce((s, l) => s + l.on_hand, 0))} {m.unit}</span></div>
            <div><span>{m.name}: {reason.name}</span><span>−{f.qty} {m.unit}</span></div>
            <div className="total"><span>Left in stock</span><span>{num((lots ?? []).reduce((s, l) => s + l.on_hand, 0) - toQty(f.qty)!)} {m.unit}</span></div>
          </div>
          <p className="muted small">{day(f.date)}</p>
          <p className="muted small">This can't be edited after saving.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
