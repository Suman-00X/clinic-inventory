'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { uploadProof } from '@/lib/api';
import Icon from './Icon';

export const Star = () => <span className="star" aria-hidden="true">*</span>;
export const RequiredNote = () => <p className="muted small"><Star /> must be filled in</p>;

export function Field({ label, hint, required, error, children }: { label: string; hint?: ReactNode; required?: boolean; error?: string; children: ReactNode }) {
  return (
    <label className={`field ${error ? 'has-error' : ''}`}>
      <span className="label">{label}{required && <Star />} {hint && <span className="muted">{hint}</span>}</span>
      {children}
      {error && <span className="field-error" role="alert">{error}</span>}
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
export function ProofInput({ value, onChange, onBusy, required, label = 'Proof' }: {
  value: Proof | null; onChange: (p: Proof | null) => void; onBusy: (b: boolean) => void; required?: boolean; label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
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
      <span className="label">{label}{required && <Star />} <span className="muted">{required ? '' : 'optional, '}photo or PDF up to 4 MB</span></span>
      {value ? (
        <div className="proof-row">
          <ProofThumb proof={value} />
          <button type="button" className="btn" onClick={() => onChange(null)}>Remove</button>
        </div>
      ) : (
        <div className={`proof-row drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void pick(e.dataTransfer.files); }}>
          <Icon name="camera" size={26} />
          <label className={`btn file-btn ${busy ? 'is-busy' : ''}`}>
            {busy ? 'Uploading…' : 'Choose file'}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </label>
          <label className={`btn file-btn camera ${busy ? 'is-busy' : ''}`}>
            Take photo
            <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </label>
          <span className="muted small drop-hint">or drop a file here</span>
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
