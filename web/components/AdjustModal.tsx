'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { money, num, toPaise, toQty, uuid } from '@/lib/format';
import { Alert, Field, Modal, ProofInput, type Proof } from './ui';

export default function AdjustModal({ entry, pricedByUser, onClose, onSaved }: {
  entry: any; pricedByUser: boolean; onClose: () => void; onSaved: (saved: { label: string; net_qty: number | null; net_amount: number; adj_count: number }) => void;
}) {
  const hasQty = entry.net_qty !== null;
  const [kind, setKind] = useState<'reversal' | 'correction'>('reversal');
  const [qty, setQty] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [proof, setProof] = useState<Proof | null>(null);
  const [uploading, setUploading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [requestId] = useState(uuid);

  const sign = kind === 'reversal' ? -1 : 1;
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
    else if (sign < 0 && q > (entry.net_qty ?? 0)) msg = `A reversal can't exceed the remaining quantity (${num(entry.net_qty)} ${entry.unit})`;
    else if (pricedByUser && sign < 0 && a > entry.net_amount) msg = `A reversal can't exceed the remaining amount (${money(entry.net_amount)})`;
    else if (!reason.trim()) msg = 'A reason is required';
    setError(msg);
    if (!msg) setConfirming(true);
  }

  async function save() {
    setBusy(true);
    try {
      const r = await api(`/entries/${entry.id}/adjustments`, {
        body: { requestId, kind, qty: qty || '0', amount: amount || '0', reason, proofId: proof?.id },
      });
      onSaved(r);
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
      setBusy(false);
    }
  }

  const title = `Correct #${entry.serial}`;
  if (confirming)
    return (
      <Modal title={title} onClose={() => !busy && setConfirming(false)}>
        <div className="calc">
          <div><span>Current net</span>{hasQty && <span>{num(entry.net_qty)} {entry.unit}</span>}{pricedByUser && <span>{money(entry.net_amount)}</span>}</div>
          <div><span>{kind === 'reversal' ? 'Reversal' : 'Correction'}: {reason}</span>
            {hasQty && <span>{sign < 0 ? '−' : '+'}{num(q!)}</span>}{pricedByUser && <span>{sign < 0 ? '−' : '+'}{money(a!)}</span>}</div>
          <div className="total"><span>New net</span>{hasQty && <span>{num(entry.net_qty + sign * q!)} {entry.unit}</span>}
            {pricedByUser && <span>{money(entry.net_amount + sign * a!)}</span>}</div>
        </div>
        <p className="note">This is permanent and can't be edited or deleted. It counts in today's reports, and the admin is told.</p>
        <div className="actions">
          <button className="btn" onClick={() => setConfirming(false)} disabled={busy}>Back</button>
          <button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Confirm and save'}</button>
        </div>
      </Modal>
    );

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={review} noValidate>
        <div className="field kinds" role="group" aria-label="Adjustment type">
          <button type="button" className="minus" aria-pressed={kind === 'reversal'} onClick={() => setKind('reversal')}><b>− Reversal</b><small>{entry.type === 'use' ? 'put back, too much typed' : 'return, refund, too much typed'}</small></button>
          <button type="button" aria-pressed={kind === 'correction'} onClick={() => setKind('correction')}><b>+ Correction</b><small>something was missed</small></button>
        </div>
        <p className="muted small">This adds a sub-entry under #{entry.serial}; the original stays as it is. {kind === 'reversal' && <button type="button" className="link" onClick={() => { if (hasQty) setQty(String(entry.net_qty)); if (pricedByUser) setAmount((entry.net_amount / 100).toFixed(2)); }}>Reverse all of it</button>}</p>
        <div className="cols">
          {hasQty && <Field label={`Quantity (${entry.unit})`} required={!pricedByUser} hint={kind === 'reversal' && `up to ${num(entry.net_qty)}`}><input inputMode="decimal" value={qty} onChange={(e) => changeQty(e.target.value)} autoFocus /></Field>}
          {pricedByUser && <Field label="Amount (₹)" required={!hasQty} hint={kind === 'reversal' && `up to ${money(entry.net_amount)}`}><input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus={!hasQty} /></Field>}
        </div>
        <Field label="Reason" required><textarea rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'reversal' ? 'e.g. Returned 5 damaged strips' : 'e.g. Delivery charge missed'} /></Field>
        <ProofInput value={proof} onChange={setProof} onBusy={setUploading} />
        {(q || a) ? <p className="net-now"><span>New net</span><span>{hasQty && <>{num(entry.net_qty)} → <b>{num(Math.max(0, entry.net_qty + sign * (q ?? 0)))} {entry.unit}</b></>}{hasQty && pricedByUser && ' · '}{pricedByUser && <>{money(entry.net_amount)} → <b>{money(Math.max(0, entry.net_amount + sign * (a ?? 0)))}</b></>}</span></p> : null}
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={uploading}>Review</button></div>
      </form>
    </Modal>
  );
}
