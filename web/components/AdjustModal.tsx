'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { money, num, toPaise, toQty, uuid } from '@/lib/format';
import { Alert, Field, Modal, ProofInput, type Proof } from './ui';

const signed = (n: number, text: string) => (n ? `${n > 0 ? '+' : '−'}${text}` : 'No change');

/** Asks for the right figures and saves the difference as a sub-entry; the original stays as it is. */
export default function AdjustModal({ entry, pricedByUser, onClose, onSaved }: {
  entry: any; pricedByUser: boolean; onClose: () => void; onSaved: (saved: { label: string; net_qty: number | null; net_amount: number; adj_count: number }) => void;
}) {
  const hasQty = entry.net_qty !== null;
  const rupees = (paise: number) => String(paise / 100);
  const [qty, setQty] = useState(hasQty ? String(entry.net_qty) : '');
  const [amount, setAmount] = useState(rupees(entry.net_amount));
  const [reason, setReason] = useState('');
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);

  const zero = (s: string) => /^0*(\.0*)?$/.test(s.trim()) && s.trim() !== '';
  const q = !hasQty ? 0 : zero(qty) ? 0 : toQty(qty);
  const a = !pricedByUser ? 0 : zero(amount) ? 0 : toPaise(amount);
  const dq = hasQty && q !== null ? Math.round((q - entry.net_qty) * 1000) / 1000 : 0;
  const da = pricedByUser && a !== null ? a - entry.net_amount : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const msg = q === null ? 'Enter a valid quantity' : a === null ? 'Enter a valid price' : !dq && !da ? 'Change the figure that is wrong' : !reason.trim() ? 'Say what was wrong' : '';
    setError(msg);
    if (msg) return;
    setBusy(true);
    try {
      onSaved(await api(`/entries/${entry.id}/adjustments`, { body: { requestId, qty: String(dq), amount: (da / 100).toFixed(2), reason, proofId: proof?.id } }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={`Correct #${entry.serial}`} onClose={() => !busy && onClose()}>
      <form onSubmit={submit} noValidate>
        <p className="muted">Type the right figures. The difference is saved under this entry, and the original stays as it is.</p>
        <div className="cols">
          {hasQty && <Field label={`Right quantity (${entry.unit})`} required hint={`was ${num(entry.net_qty)}`}><input className="big" inputMode="decimal" value={qty} onChange={(e) => { setQty(e.target.value); setError(''); }} autoFocus /></Field>}
          {pricedByUser && <Field label="Right price" required hint={`was ${money(entry.net_amount)}`}><span className="rupee"><input className="big" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(''); }} autoFocus={!hasQty} /></span></Field>}
        </div>
        <p className="net-now"><span>Correction</span><b>{!dq && !da ? 'No change yet' : [hasQty && (dq || !pricedByUser) && signed(dq, `${num(Math.abs(dq))} ${entry.unit}`), pricedByUser && (da || !hasQty) && signed(da, money(Math.abs(da)))].filter(Boolean).join(' · ')}</b></p>
        <button type="button" className="link small cancel-all" onClick={() => { if (hasQty) setQty('0'); if (pricedByUser) setAmount('0'); setError(''); }}>The whole entry is wrong: set it to 0</button>
        <Field label="What was wrong?" required><textarea rows={2} maxLength={300} value={reason} onChange={(e) => { setReason(e.target.value); setError(''); }} placeholder="e.g. Returned 5 damaged strips" /></Field>
        <ProofInput value={proof} onChange={setProof} onBusy={setUploading} />
        <p className="note">This is permanent. It counts in today's reports, and the admin is told.</p>
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button><button className="btn primary" disabled={uploading || busy}>{busy ? 'Saving…' : 'Save correction'}</button></div>
      </form>
    </Modal>
  );
}
