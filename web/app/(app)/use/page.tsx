'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import QuickAdd, { PickOrAdd } from '@/components/QuickAdd';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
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
  if (!can.use) return <Alert>You don't have permission to use products.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <div className="head"><h1>Use product</h1></div>
      <p className="muted">Take a product out of the inventory. Only the quantity changes; no price is counted.</p>
      {saved.length > 0 && <p className="done" role="status">Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}.</p>}
      <UseForm key={round} meta={meta} reloadMeta={reload} product={round ? '' : params.get('product') ?? ''} onSaved={(e) => { setSaved(e); setRound(round + 1); window.scrollTo(0, 0); }} />
    </>
  );
}

function UseForm({ meta, reloadMeta, product, onSaved }: { meta: any; reloadMeta: () => Promise<void>; product: string; onSaved: (e: any[]) => void }) {
  const [f, setF] = useState({ date: meta.today as string, category: '', materialId: product, qty: '', reasonId: String(meta.reasons.find((r: any) => r.active)?.id ?? ''), lotId: '', party: '', note: '' });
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
      const { category, ...rest } = f;
      onSaved((await api('/entries', { body: { type: 'use', requestId, proofId: proof?.id, ...rest, lotId: f.lotId || null } })).entries);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
      setBusy(false);
    }
  }

  return (
    <>
      <form className="card form" onSubmit={submit} noValidate>
        <div className="cols">
          <Field label="Date"><input type="date" max={meta.today} value={f.date} onChange={(e) => set({ date: e.target.value, lotId: '' })} /></Field>
          <Field label="Category"><select value={f.category} onChange={(e) => set({ category: e.target.value, materialId: '', lotId: '' })}><option value="">All categories</option>{meta.categories.filter((c: any) => c.stocked).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <Field label="Product"><select value={f.materialId} onChange={(e) => set({ materialId: e.target.value, lotId: '' })}><option value="">Choose…</option>{meta.materials.filter((x: any) => !f.category || String(x.category_id) === f.category).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        </div>
        <div className="cols">
          <Field label={`Quantity${m ? ` (${m.unit})` : ''}`} hint={m && !loading && `${num(available)} available`}><input inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} /></Field>
          <Field label="What happened to it">
            <PickOrAdd what="reason" value={f.reasonId} onChange={(v) => set({ reasonId: v, lotId: '' })} onNew={() => setAdding(true)} options={meta.reasons.filter((r: any) => r.active).map((r: any) => [r.id, r.name])} />
          </Field>
          <Field label="Batch" hint="optional"><select disabled={!m} value={f.lotId} onChange={(e) => set({ lotId: e.target.value })}><option value="">Automatic: earliest expiry first</option>{usable.map((l) => <option key={l.id} value={l.id}>{l.batch_no || `#${l.serial}`} · {num(l.on_hand)} left{l.expiry ? ` · exp ${day(l.expiry)}` : ''}</option>)}</select></Field>
          <Field label="Used by" hint="optional"><input list="parties" maxLength={80} placeholder="e.g. OPD, Ward, Dr. room" value={f.party} onChange={(e) => set({ party: e.target.value })} /></Field>
        </div>
        <datalist id="parties">{meta.parties.map((p: string) => <option key={p} value={p} />)}</datalist>
        <Field label="Notes" hint="optional"><textarea rows={2} maxLength={500} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        <ProofInput value={proof} onChange={setProof} onBusy={setUploading} />
        <Alert>{error}</Alert>
        <div className="actions"><button className="btn primary" disabled={uploading || loading}>Review</button></div>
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
          <p className="note">Entries are permanent. Mistakes are fixed later with a reversal or correction.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </>
  );
}
