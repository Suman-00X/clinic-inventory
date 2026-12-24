'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { money, num, toPaise, toQty, uuid } from '@/lib/format';
import { Alert, Field, Modal, ProofInput, type Proof } from './ui';

export default function AdjustModal({ entry, pricedByUser, onClose, onSaved }: {
  entry: any; pricedByUser: boolean; onClose: () => void; onSaved: (label: string) => void;
}) {
  const hasQty = entry.net_qty !== null;
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);

  const q = qty ? toQty(qty) : 0;
  const a = amount ? toPaise(amount) : 0;

  function changeQty(v: string) {
    setQty(v);
    // Suggest the matching share of the money; it stays editable.
    const n = toQty(v);
    if (hasQty && pricedByUser && n !== null && entry.net_qty > 0) setAmount((Math.round((n * entry.net_amount) / entry.net_qty) / 100).toFixed(2));
  }

  function review(e: FormEvent) {
    e.preventDefault();
    let msg = '';
    if (q === null) msg = 'Enter a valid quantity (up to 3 decimals)';
    else if (a === null) msg = 'Enter a valid amount';
    else if (!q && !a) msg = hasQty ? (pricedByUser ? 'Enter a quantity, an amount, or both' : 'Enter a quantity') : 'Enter an amount';
    else if (q > (entry.net_qty ?? 0)) msg = `A reversal can't exceed the remaining quantity (${num(entry.net_qty)} ${entry.unit})`;
    else if (pricedByUser && a > entry.net_amount) msg = `A reversal can't exceed the remaining amount (${money(entry.net_amount)})`;
    else if (!reason.trim()) msg = 'A reason is required';
    setError(msg);
    if (!msg) setConfirming(true);
  }

  async function save() {
    setBusy(true);
    try {
      const r = await api(`/entries/${entry.id}/adjustments`, {
        body: { requestId, qty: qty || '0', amount: amount || '0', reason, proofId: proof?.id },
      });
      onSaved(r.label);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
      setBusy(false);
    }
  }

  const title = `Reverse #${entry.serial}`;
  if (confirming)
    return (
      <Modal title={title} onClose={() => !busy && setConfirming(false)}>
        <div className="calc">
          <div><span>Current net</span>{hasQty && <span>{num(entry.net_qty)} {entry.unit}</span>}{pricedByUser && <span>{money(entry.net_amount)}</span>}</div>
          <div><span>Reversal: {reason}</span>
            {hasQty && <span>−{num(q!)}</span>}{pricedByUser && <span>−{money(a!)}</span>}</div>
          <div className="total"><span>New net</span>{hasQty && <span>{num(entry.net_qty - q!)} {entry.unit}</span>}
            {pricedByUser && <span>{money(entry.net_amount - a!)}</span>}</div>
        </div>
        <p className="note">This is permanent and can't be edited or deleted. It counts in today's reports; earlier periods stay as they are.</p>
        <div className="actions">
          <button className="btn" onClick={() => setConfirming(false)} disabled={busy}>Back</button>
          <button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Confirm and save'}</button>
        </div>
      </Modal>
    );

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={review} noValidate>
        <p className="muted">Saved transactions can't be edited. A reversal takes back all or part of one: a return, a refund or a wrong figure. The admin is told who made it.</p>
        <button type="button" className="btn field" onClick={() => { if (hasQty) setQty(String(entry.net_qty)); if (pricedByUser) setAmount((entry.net_amount / 100).toFixed(2)); }}>Reverse all of it</button>
        <div className="cols">
          {hasQty && <Field label={`Quantity (${entry.unit})`} required={!pricedByUser} hint={`up to ${num(entry.net_qty)}`}><input inputMode="decimal" value={qty} onChange={(e) => changeQty(e.target.value)} autoFocus /></Field>}
          {pricedByUser && <Field label="Amount (₹)" required={!hasQty} hint={`up to ${money(entry.net_amount)}`}><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={!hasQty} /></Field>}
        </div>
        <Field label="Reason" required><textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Returned 5 damaged strips" /></Field>
        <ProofInput value={proof} onChange={setProof} onBusy={setUploading} />
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={uploading}>Review</button></div>
      </form>
    </Modal>
  );
}
