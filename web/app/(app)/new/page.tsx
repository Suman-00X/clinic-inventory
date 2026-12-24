'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Alert, Field, Modal, ProofInput, type Proof } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { MODES, day, money, num, toPaise, toQty, uuid } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = [['purchase', 'Purchase'], ['issue', 'Issue stock'], ['wastage', 'Wastage'], ['count', 'Stock count'], ['opening', 'Opening stock'], ['expense', 'Expense'], ['payment', 'Supplier payment']] as const;
type Line = { key: string; category: string; materialId: string; qty: string; amount: string; batchNo: string; expiry: string };
const blank = (): Line => ({ key: uuid(), category: '', materialId: '', qty: '', amount: '', batchNo: '', expiry: '' });

export default function NewPage() {
  return <Suspense><New /></Suspense>;
}

function New() {
  const { can } = useSession();
  const params = useSearchParams();
  const tabs = TABS.filter(([k]) => can[k]);
  const asked = params.get('type');
  const [type, setType] = useState<string>(tabs.find(([k]) => k === asked)?.[0] ?? tabs[0]?.[0] ?? '');
  const [round, setRound] = useState(0);
  const [saved, setSaved] = useState<{ id: number; serial: number }[]>([]);
  const { data: meta, error, reload } = useApi('/meta');
  if (!tabs.length) return <Alert>Your role is read only.</Alert>;
  if (!meta) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <div className="head"><h1>New entry</h1></div>
      <div className="seg field" role="group" aria-label="Entry type">{tabs.map(([k, l]) => <button key={k} aria-pressed={type === k} onClick={() => { setType(k); setSaved([]); }}>{l}</button>)}</div>
      {saved.length > 0 && <p className="done" role="status">Saved {saved.map((s, i) => <span key={s.id}>{i > 0 && ', '}<Link href={`/entries/${s.id}`}>#{s.serial}</Link></span>)}.</p>}
      <EntryForm key={`${type}-${round}`} type={type} meta={meta} supplier={round === 0 ? params.get('supplier') ?? '' : ''}
        onSaved={(e) => { setSaved(e); setRound(round + 1); void reload(); window.scrollTo(0, 0); }} />
    </>
  );
}

function EntryForm({ type, meta, supplier, onSaved }: { type: string; meta: any; supplier: string; onSaved: (e: any[]) => void }) {
  const [f, setF] = useState<Record<string, string>>({ date: meta.today, supplierId: supplier });
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v }));
  const text = (k: string) => ({ value: f[k] ?? '', onChange: (e: { target: { value: string } }) => set(k, e.target.value) });

  const bill = type === 'purchase' || type === 'opening';
  const byLot = type === 'wastage' || type === 'count';
  const { data: lots } = useApi(!bill && f.materialId ? `/stock/${f.materialId}/lots` : null);
  const { data: dues } = useApi(type === 'payment' ? '/suppliers' : null);
  const materials = meta.materials.filter((m: any) => m.active || byLot || type === 'issue');
  const find = (id?: string) => meta.materials.find((m: any) => String(m.id) === id);
  const category = (id: unknown) => meta.categories.find((c: any) => String(c.id) === String(id));
  const material = find(f.materialId);
  const lot = lots?.find((l: any) => String(l.id) === f.lotId);
  const due = dues?.find((s: any) => String(s.id) === f.supplierId)?.due;
  const total = lines.reduce((s, l) => s + (toPaise(l.amount) ?? 0), 0);
  const usable = (lots ?? []).filter((l: any) => l.received <= f.date && (!l.expiry || l.expiry >= f.date));
  const available = usable.reduce((s: number, l: any) => s + l.on_hand, 0);
  const proofNeeded = type === 'purchase' ? lines.some((l) => category(find(l.materialId)?.category_id)?.proof_required) : type === 'expense' && Boolean(category(f.categoryId)?.proof_required);

  function check(): string {
    if (bill) {
      if (type === 'purchase' && !f.supplierId) return 'Choose a supplier';
      for (const [i, l] of lines.entries()) {
        const at = lines.length > 1 ? ` in item ${i + 1}` : '';
        if (!l.materialId) return `Choose a material${at}`;
        if (!toQty(l.qty)) return `Enter a valid quantity${at}`;
        if (toPaise(l.amount) === null) return `Enter a valid amount${at}`;
        if (find(l.materialId)?.track_expiry && !l.expiry) return `Enter the expiry date${at}`;
      }
    } else if (type === 'issue' || byLot) {
      if (!f.materialId) return 'Choose a material';
      if (byLot && !f.lotId) return 'Choose a batch';
      if (type === 'count' ? toQty(f.counted ?? '') === null : !toQty(f.qty ?? '')) return 'Enter a valid quantity';
      if (type === 'issue' && !f.party?.trim()) return 'Enter who it is issued to';
      if (byLot && !f.note?.trim()) return 'A reason is required';
    } else {
      if (type === 'expense' && !f.categoryId) return 'Choose a category';
      if (type === 'payment' && !f.supplierId) return 'Choose a supplier';
      if (!toPaise(f.amount ?? '')) return 'Enter a valid amount';
      if (!f.paymentMode) return 'Choose a payment mode';
    }
    if (proofNeeded && !proof) return 'Attach the bill photo or PDF';
    return '';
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
      const { materialId, lotId, supplierId, categoryId, ...rest } = f;
      const body = {
        type, requestId, proofId: proof?.id, ...rest,
        ...(bill ? { lines: lines.map(({ key, category: _c, expiry, ...l }) => ({ ...l, expiry: expiry || null })) } : { materialId, lotId: lotId || null }),
        supplierId, categoryId,
      };
      onSaved((await api('/entries', { body })).entries);
    } catch (e) {
      setError((e as Error).message);
      setReview(false);
      setBusy(false);
    }
  }

  const supplierSelect = (
    <Field label="Supplier"><select {...text('supplierId')}><option value="">Choose…</option>{meta.suppliers.filter((s: any) => s.active || type === 'payment').map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
  );
  const pickMaterial = (cat: string, value: string, onCat: (v: string) => void, onMat: (v: string) => void) => (
    <>
      <Field label="Category"><select value={cat} onChange={(e) => onCat(e.target.value)}><option value="">All categories</option>{meta.categories.filter((c: any) => c.kind === 'material' && c.active).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Material"><select value={value} onChange={(e) => onMat(e.target.value)}><option value="">Choose…</option>{materials.filter((m: any) => !cat || String(m.category_id) === cat).map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Field>
    </>
  );
  const edit = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const summary: [string, string][] = bill
    ? [...lines.map((l): [string, string] => [`${find(l.materialId)?.name}, ${l.qty} ${find(l.materialId)?.unit}`, money(toPaise(l.amount) ?? 0)]), ['Total', money(total)]]
    : type === 'expense' ? [[category(f.categoryId)?.name, money(toPaise(f.amount ?? '') ?? 0)]]
    : type === 'payment' ? [[meta.suppliers.find((s: any) => String(s.id) === f.supplierId)?.name, money(toPaise(f.amount ?? '') ?? 0)]]
    : type === 'count' ? [[`${material?.name}: system stock`, `${num(lot?.on_hand ?? 0)} ${material?.unit}`], ['Counted', `${f.counted} ${material?.unit}`]]
    : [[`${material?.name}${f.party ? ` to ${f.party}` : ''}`, `${f.qty} ${material?.unit}`]];

  return (
    <form className="card form" onSubmit={submit} noValidate>
      {!meta.materials.length && type !== 'expense' && type !== 'payment' && <p className="note">Add your materials on the <Link href="/stock">Stock</Link> page first.</p>}
      {type === 'purchase' && !meta.suppliers.length && <p className="note">Add a supplier on the <Link href="/suppliers">Suppliers</Link> page first.</p>}
      <div className="cols">
        <Field label="Date"><input type="date" max={meta.today} {...text('date')} /></Field>
        {(type === 'purchase' || type === 'payment') && supplierSelect}
        {type === 'expense' && <Field label="Category"><select {...text('categoryId')}><option value="">Choose…</option>{meta.categories.filter((c: any) => c.kind === 'expense' && c.active).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
        {type === 'purchase' && <Field label="Bill number"><input maxLength={60} {...text('reference')} /></Field>}
      </div>

      {bill && lines.map((l, i) => {
        const m = find(l.materialId);
        return (
          <div className="line" key={l.key}>
            <div className="line-head"><b>Item {i + 1}</b>{lines.length > 1 && <button type="button" className="link" onClick={() => setLines(lines.filter((x) => x !== l))}>Remove</button>}</div>
            <div className="cols">{pickMaterial(l.category, l.materialId, (v) => edit(l.key, { category: v, materialId: '' }), (v) => edit(l.key, { materialId: v }))}</div>
            <div className="cols">
              <Field label={`Quantity${m ? ` (${m.unit})` : ''}`}><input inputMode="decimal" value={l.qty} onChange={(e) => edit(l.key, { qty: e.target.value })} /></Field>
              <Field label="Total amount (₹)"><input inputMode="decimal" value={l.amount} onChange={(e) => edit(l.key, { amount: e.target.value })} /></Field>
              <Field label="Batch number"><input maxLength={60} value={l.batchNo} onChange={(e) => edit(l.key, { batchNo: e.target.value })} /></Field>
              <Field label="Expiry date" hint={m && !m.track_expiry && 'optional'}><input type="date" value={l.expiry} onChange={(e) => edit(l.key, { expiry: e.target.value })} /></Field>
            </div>
          </div>
        );
      })}
      {bill && <div className="head"><button type="button" className="btn" disabled={lines.length >= 50} onClick={() => setLines([...lines, blank()])}>+ Add item</button><b>Total {money(total)}</b></div>}

      {(type === 'issue' || byLot) && (
        <>
          <div className="cols">{pickMaterial(f.category ?? '', f.materialId ?? '', (v) => setF((o) => ({ ...o, category: v, materialId: '', lotId: '' })), (v) => setF((o) => ({ ...o, materialId: v, lotId: '' })))}</div>
          <div className="cols">
            <Field label="Batch" hint={type === 'issue' && 'optional'}>
              <select {...text('lotId')} disabled={!f.materialId}><option value="">{type === 'issue' ? 'Automatic: earliest expiry first' : 'Choose…'}</option>
                {(type === 'issue' ? usable : lots ?? []).map((l: any) => <option key={l.id} value={l.id}>{l.batch_no || `#${l.serial}`} · {num(l.on_hand)} left{l.expiry ? ` · exp ${day(l.expiry)}` : ''}</option>)}</select>
            </Field>
            {type === 'count'
              ? <Field label={`Counted quantity${material ? ` (${material.unit})` : ''}`} hint={lot && `system: ${num(lot.on_hand)}`}><input inputMode="decimal" {...text('counted')} /></Field>
              : <Field label={`Quantity${material ? ` (${material.unit})` : ''}`} hint={lots && `${num(lot ? lot.on_hand : type === 'issue' ? available : 0)} available`}><input inputMode="decimal" {...text('qty')} /></Field>}
            {type === 'issue' && <Field label="Issued to"><input list="parties" maxLength={80} placeholder="e.g. OPD, Ward, Dr. room" {...text('party')} /></Field>}
          </div>
        </>
      )}

      {(type === 'expense' || type === 'payment') && (
        <div className="cols">
          <Field label="Amount (₹)" hint={due !== undefined && (due > 0 ? `due ${money(due)}` : due < 0 ? `advance ${money(-due)}` : 'nothing due')}><input inputMode="decimal" {...text('amount')} /></Field>
          <Field label="Payment mode"><select {...text('paymentMode')}><option value="">Choose…</option>{Object.entries(MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {type === 'expense' && <Field label="Paid to" hint="optional"><input list="parties" maxLength={80} {...text('party')} /></Field>}
          <Field label="Reference number" hint="optional"><input maxLength={60} {...text('reference')} /></Field>
        </div>
      )}
      <datalist id="parties">{meta.parties.map((p: string) => <option key={p} value={p} />)}</datalist>
      <Field label={byLot ? 'Reason' : 'Notes'} hint={!byLot && 'optional'}><textarea rows={2} maxLength={500} {...text('note')} /></Field>
      <ProofInput value={proof} onChange={setProof} onBusy={setUploading} required={proofNeeded} />
      <Alert>{error}</Alert>
      <div className="actions"><button className="btn primary" disabled={uploading}>Review</button></div>

      {review && (
        <Modal title="Check before saving" onClose={() => !busy && setReview(false)}>
          <div className="calc">{summary.map(([k, v], i) => <div key={i} className={k === 'Total' ? 'total' : ''}><span>{k}</span><span>{v}</span></div>)}</div>
          <p className="muted small">{day(f.date)}{proof ? ' · Proof attached' : ' · No proof attached'}</p>
          <p className="note">Entries are permanent. Mistakes are fixed later with a reversal or correction.</p>
          <div className="actions"><button type="button" className="btn" disabled={busy} onClick={() => setReview(false)}>Back</button><button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Confirm and save'}</button></div>
        </Modal>
      )}
    </form>
  );
}
