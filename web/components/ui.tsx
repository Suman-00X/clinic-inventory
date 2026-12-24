'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { uploadProof } from '@/lib/api';

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label} {hint && <span className="muted">{hint}</span>}</span>
      {children}
    </label>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header className="modal-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
      </header>
      {children}
    </dialog>
  );
}

export const Alert = ({ children }: { children?: ReactNode }) => (children ? <p className="alert" role="alert">{children}</p> : null);

export type Proof = { id: string; mime: string };
export function ProofInput({ value, onChange, onBusy, required }: {
  value: Proof | null; onChange: (p: Proof | null) => void; onBusy: (b: boolean) => void; required?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function pick(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      onChange(await uploadProof(file));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <div className="field">
      <span className="label">Proof <span className="muted">{required ? 'required: bill photo or PDF' : 'optional: photo or PDF'}</span></span>
      {value ? (
        <div className="proof-row">
          <ProofThumb proof={value} />
          <button type="button" className="btn" onClick={() => onChange(null)}>Remove</button>
        </div>
      ) : (
        <div className="proof-row">
          <label className={`btn file-btn ${busy ? 'is-busy' : ''}`}>
            {busy ? 'Uploading…' : 'Choose file'}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </label>
          <label className={`btn file-btn camera ${busy ? 'is-busy' : ''}`}>
            Take photo
            <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </label>
        </div>
      )}
      <Alert>{error}</Alert>
    </div>
  );
}

export function ProofThumb({ proof }: { proof: Proof }) {
  const url = `/api/proofs/${proof.id}`;
  return (
    <a className="proof-thumb" href={url} target="_blank" rel="noreferrer">
      {proof.mime === 'application/pdf' ? <span>PDF ↗</span> : <img src={url} alt="Proof, opens full size" />}
    </a>
  );
}
