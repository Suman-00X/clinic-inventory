'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import Icon from '@/components/Icon';
import QuickAdd from '@/components/QuickAdd';
import Select from '@/components/Select';
import { Alert, Field, Modal, ProofInput, RequiredNote, Star, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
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
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <header className="hero out"><span className="hero-icon"><Icon name="out" size={28} /></span><div><h1>Take out</h1><p>Take a product from the inventory. Only the quantity goes down; no price is counted.</p></div></header>
      {saved.length > 0 && <p className="done" role="status">Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}.</p>}
      <UseForm key={round} meta={meta} reloadMeta={reload} product={round ? '' : params.get('product') ?? ''} onSaved={(e) => { setSaved(e); setRound(round + 1); window.scrollTo(0, 0); }} />
    </>
  );
}

function UseForm({ meta, reloadMeta, product, onSaved }: { meta: any; reloadMeta: () => Promise<void>; product: string; onSaved: (e: any[]) => void }) {
  const [f, setF] = useState({ date: meta.today as string, materialId: product, qty: '', reasonId: String(meta.reasons.find((r: any) => r.active)?.id ?? ''), lotId: '', party: '', note: '' });
  const [adding, setAdding] = useState(false);
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);
  const set = (patch: Partial<typeof f>) => setF((o) => ({ ...o, ...patch }));
  const { data: lots, loading } = useApi<any[]>(f.materialId ? `/stock/${f.materialId}/lots` : null);
  const m = meta.materials.find((x: any) => String(x.id) === f.materialId);
  const reason = meta.reasons.find((r: any) => String(r.id) === f.reasonId);
  const usable = (loading ? [] : lots ?? []).filter((l) => l.received <= f.date && (reason?.allow_expired || !l.expiry || l.expiry >= f.date));
  const available = usable.filter((l) => !f.lotId || String(l.id) === f.lotId).reduce((s, l) => s + l.on_hand, 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = toQty(f.qty);
    const msg = !f.materialId ? 'Choose a product' : !q ? 'Enter a valid quantity' : !f.reasonId ? 'Choose what happened to it' : q > available ? `Only ${num(available)} ${m.unit} available` : '';
    setError(msg);
    if (!msg) setReview(true);
  }
  async function save() {
    setBusy(true);
    try {
      onSaved((await api('/entries', { body: { type: 'use', requestId, proofId: proof?.id, ...f, lotId: f.lotId || null } })).entries);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
      setBusy(false);
    }
  }

  const taking = toQty(f.qty) ?? 0;
  const left = available - taking;
  const step = (n: number) => set({ qty: String(Math.max(0, Math.min(available, Math.round((taking + n) * 1000) / 1000))) });
  return (
    <>
      <form className="entry-form" onSubmit={submit} noValidate>
        <div>
          <section className="card step"><h2><span className="step-no">1</span>What are you taking?</h2>
            <div className="cols">
              <Field label="Product" required><Select what="product" placeholder="Search a product" value={f.materialId} onChange={(v) => set({ materialId: v, lotId: '', qty: '' })} options={meta.materials.map((x: any) => ({ value: String(x.id), label: x.name, note: meta.categories.find((c: any) => c.id === x.category_id)?.name }))} /></Field>
              <Field label="Date" required><input type="date" max={meta.today} value={f.date} onChange={(e) => set({ date: e.target.value, lotId: '' })} /></Field>
            </div>
            <div className="field"><span className="label" id="qty-label">Quantity{m && ` (${m.unit})`}<Star /></span>
              <div className="stepper"><button type="button" className="btn" aria-label="One less" disabled={!m || taking <= 0} onClick={() => step(-1)}>−</button>
                <input className="big" aria-labelledby="qty-label" inputMode="decimal" placeholder="0" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
                <button type="button" className="btn" aria-label="One more" disabled={!m || taking >= available} onClick={() => step(1)}>+</button></div>
            </div>
          </section>
          <section className="card step"><h2><span className="step-no">2</span>Why?<Star /></h2>
            <div className="chips field" role="group" aria-label="Reason">
              {meta.reasons.filter((r: any) => r.active).map((r: any) => <button type="button" key={r.id} className="chip" aria-pressed={f.reasonId === String(r.id)} onClick={() => set({ reasonId: String(r.id), lotId: '' })}>{r.name}</button>)}
              <button type="button" className="chip dashed" onClick={() => setAdding(true)}><Icon name="plus" size={16} />New reason</button>
            </div>
            <div className="cols">
              <Field label="Who is it for?"><input list="parties" maxLength={80} placeholder="e.g. OPD, Ward, Dr. room" value={f.party} onChange={(e) => set({ party: e.target.value })} /></Field>
              <Field label="Batch"><Select what="batch" disabled={!m} empty="Automatic: earliest expiry first" value={f.lotId} onChange={(v) => set({ lotId: v })} options={usable.map((l) => ({ value: String(l.id), label: l.batch_no || `#${l.serial}`, note: `${num(l.on_hand)} left${l.expiry ? ` · expires ${day(l.expiry)}` : ''}` }))} /></Field>
            </div>
            <datalist id="parties">{meta.parties.map((p: string) => <option key={p} value={p} />)}</datalist>
            <Field label="Notes"><textarea rows={2} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
            <ProofInput label="Photo" value={proof} onChange={setProof} onBusy={setUploading} />
          </section>
        </div>
        <aside className="summary out">
          <div className="summary-total"><span>{m?.name ?? 'No product yet'}</span><strong>{m ? `${num(Math.max(0, left))} ${m.unit}` : '0'}</strong><span>{m ? (loading ? 'Checking stock…' : 'left after this') : 'Choose a product to see its stock'}</span></div>
          {m && !loading && <><div className="meter" role="img" aria-label={`${num(Math.max(0, left))} of ${num(available)} ${m.unit} left`}><div style={{ width: `${available ? Math.max(0, (left / available) * 100) : 0}%` }} /></div>
            <ul><li><span>Available now</span><b>{num(available)}</b></li><li><span>{reason?.name ?? 'Taking out'}</span><b>−{num(taking)}</b></li></ul>
            {left < 0 && <Alert>Only {num(available)} {m.unit} available.</Alert>}
            {left >= 0 && m.min_stock > 0 && left <= m.min_stock && <p className="price-note up"><span>⚠ At or below the low-stock level of {num(m.min_stock)}</span></p>}</>}
          <Alert>{error}</Alert>
          <button className="btn primary wide-btn" disabled={uploading || loading}>Check and save</button>
          <RequiredNote />
        </aside>
      </form>
      {adding && <QuickAdd kind="reason" meta={meta} onClose={() => setAdding(false)} onSaved={async (r) => { await reloadMeta(); set({ reasonId: String(r.id), lotId: '' }); setAdding(false); }} />}
      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">
            <div><span>In stock now</span><span>{num((lots ?? []).reduce((s, l) => s + l.on_hand, 0))} {m.unit}</span></div>
            <div><span>{m.name}: {reason.name}{f.party && `, ${f.party}`}</span><span>−{f.qty} {m.unit}</span></div>
            <div className="total"><span>Left in stock</span><span>{num((lots ?? []).reduce((s, l) => s + l.on_hand, 0) - toQty(f.qty)!)} {m.unit}</span></div>
          </div>
          <p className="muted small">{day(f.date)}</p>
          <p className="note">Once saved, this can't be edited. A mistake can only be reversed, and the admin is told.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
