'use client';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import Select from './Select';
import { Alert, Field, Modal } from './ui';

export type FieldDef = {
  name: string; label: string; hint?: string; type?: 'text' | 'password' | 'select' | 'check' | 'area';
  options?: [string | number, string, string?][]; required?: boolean; default?: unknown; max?: number; /** Shown only when this is true for what is filled in so far. */ when?: (v: Record<string, any>) => boolean;
};

/** A small add/edit form in a dialog, driven by a list of fields. */
export default function RecordForm({ title, path, method, fields, record, onClose, onSaved, toBody = (x) => x }: {
  title: string; path: string; method: 'POST' | 'PUT' | 'PATCH'; fields: FieldDef[]; record?: any; onClose: () => void; onSaved: (saved: any) => void; toBody?: (v: Record<string, any>) => object;
}) {
  const [v, setV] = useState<Record<string, any>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, f.type === 'check' ? (record?.[f.name] ?? f.default ?? false) : String(record?.[f.name] ?? f.default ?? '')])));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    const shown = fields.filter((f) => !f.when || f.when(v));
    const missing = shown.find((f) => f.required && !String(v[f.name]).trim());
    if (missing) return setError(`${missing.label} is required`);
    setBusy(true);
    try {
      // A blank password on an edit means "keep the current one".
      const body = Object.fromEntries(Object.entries(v).filter(([k, x]) => shown.some((f) => f.name === k) && !(k === 'password' && x === '')));
      onSaved(await api(path, { method, body: toBody(body) }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }));
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {fields.filter((f) => !f.when || f.when(v)).map((f) => f.type === 'check' ? (
          <label className="check" key={f.name}><input type="checkbox" checked={v[f.name]} onChange={(e) => set(f.name, e.target.checked)} /><span>{f.label}{f.hint && <small className="muted" style={{ display: 'block' }}>{f.hint}</small>}</span></label>
        ) : (
          <Field key={f.name} label={f.label} hint={f.hint} required={f.required}>
            {f.type === 'select' ? <Select what={f.label.toLowerCase()} value={v[f.name]} onChange={(x) => set(f.name, x)} options={f.options!.map(([value, label, group]) => ({ value: String(value), label, group }))} />
              : f.type === 'area' ? <textarea rows={2} maxLength={f.max} value={v[f.name]} onChange={(e) => set(f.name, e.target.value)} />
              : <input type={f.type ?? 'text'} maxLength={f.max} autoComplete={f.type === 'password' ? 'new-password' : 'off'} value={v[f.name]} onChange={(e) => set(f.name, e.target.value)} />}
          </Field>
        ))}
        <Alert>{error}</Alert>
        <div className="actions"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}
