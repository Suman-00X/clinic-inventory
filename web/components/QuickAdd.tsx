'use client';
import RecordForm, { type FieldDef } from './RecordForm';

export type Kind = 'category' | 'product' | 'supplier' | 'reason';

const PATH = { category: '/categories', product: '/materials', supplier: '/suppliers', reason: '/reasons' };
const active: FieldDef = { name: 'active', label: 'Active (shown in dropdowns)', type: 'check', default: true };

export function fieldsFor(kind: Kind, meta: any, editing: any): FieldDef[] {
  const name = (max = 120): FieldDef => ({ name: 'name', label: 'Name', required: true, max });
  const edit = editing?.id ? [active] : [];
  if (kind === 'category')
    return [
      name(),
      ...(editing?.id ? [] : [{ name: 'stocked', label: 'Keep its products in the inventory (untick for repairs, rent and other costs)', type: 'check', default: true } as FieldDef]),
      { name: 'proof_required', label: 'A bill photo is required', type: 'check' }, ...edit,
    ];
  if (kind === 'product')
    return [
      name(),
      { name: 'category_id', label: 'Category', type: 'select', required: true, options: meta.categories.filter((c: any) => c.stocked && (c.active || c.id === editing?.category_id)).map((c: any) => [c.id, c.name]) },
      { name: 'unit', label: 'Unit', hint: 'e.g. strip, box, vial, piece', required: true, max: 20 },
      { name: 'min_stock', label: 'Low-stock level', hint: 'alert at or below this; 0 for none', default: '0' },
      { name: 'track_expiry', label: 'Expiry date is required when adding it', type: 'check' }, ...edit,
    ];
  if (kind === 'reason') return [name(60), ...edit];
  return [
    name(), { name: 'phone', label: 'Phone', hint: 'optional', max: 20 }, { name: 'gstin', label: 'GSTIN', hint: 'optional', max: 15 },
    { name: 'address', label: 'Address', hint: 'optional', type: 'area', max: 300 }, ...edit,
  ];
}

/** Adds or edits a category, product, supplier or reason. */
export default function QuickAdd({ kind, meta, record, onClose, onSaved }: { kind: Kind; meta: any; record?: any; onClose: () => void; onSaved: (row: any) => void }) {
  const id = record?.id;
  return (
    <RecordForm title={`${id ? 'Edit' : 'Add'} ${kind}`} path={`${PATH[kind]}${id ? `/${id}` : ''}`} method={id ? 'PUT' : 'POST'}
      fields={fieldsFor(kind, meta, record)} record={record} onClose={onClose} onSaved={onSaved} />
  );
}

export const NEW = '__new';
/** A dropdown whose first choice opens a form to add what is missing. */
export function PickOrAdd({ value, onChange, options, what, onNew, blank = 'Choose…', disabled }: {
  value: string; onChange: (v: string) => void; options: [string | number, string][]; what: string; onNew?: () => void; blank?: string; disabled?: boolean;
}) {
  return (
    <select value={value} disabled={disabled} onChange={(e) => (e.target.value === NEW ? onNew!() : onChange(e.target.value))}>
      <option value="">{blank}</option>
      {onNew && <option value={NEW}>+ Add new {what}…</option>}
      {options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
    </select>
  );
}
