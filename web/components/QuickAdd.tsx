'use client';
import RecordForm, { type FieldDef } from './RecordForm';

export type Kind = 'category' | 'product' | 'supplier' | 'reason';

const PATH = { category: '/categories', product: '/materials', supplier: '/suppliers', reason: '/reasons' };
const active: FieldDef = { name: 'active', label: 'Active (shown in dropdowns)', type: 'check', default: true };

export const categoryGroup = (c: any) => (c.stocked ? 'Kept in the inventory' : 'Other expenses');
export const categoryOptions = (rows: any[] | undefined) => (rows ?? []).map((c) => ({ value: String(c.id), label: c.name, group: categoryGroup(c) }));

export function fieldsFor(kind: Kind, meta: any, editing: any): FieldDef[] {
  const name = (max = 120): FieldDef => ({ name: 'name', label: 'Name', required: true, max });
  const edit = editing?.id ? [active] : [];
  if (kind === 'category')
    return [
      name(),
      ...(editing?.id ? [] : [{ name: 'stocked', label: 'Its products are kept in the inventory (untick for things like rent, bills and repairs)', type: 'check', default: true } as FieldDef]),
      ...edit,
    ];
  if (kind === 'product') {
    const stocked = (v: Record<string, any>) => meta.categories.find((c: any) => String(c.id) === String(v.category_id))?.stocked !== false;
    const was = editing?.id && meta.categories.find((c: any) => c.id === editing.category_id)?.stocked;
    return [
      { name: 'category_id', label: 'Category', type: 'select', required: true, options: meta.categories.filter((c: any) => (c.active || c.id === editing?.category_id) && (!editing?.id || c.stocked === was)).map((c: any) => [c.id, c.name, categoryGroup(c)]) },
      { ...name(), hint: 'such as Paracetamol 500mg or Electricity bill' },
      { name: 'unit', label: 'Unit', hint: 'e.g. strip, box, vial, piece', required: true, max: 20, when: stocked },
      { name: 'min_stock', label: 'Low-stock level', hint: 'alert at or below this; 0 for none', default: '0', when: stocked },
      { name: 'track_expiry', label: 'Expiry date is required when adding it', type: 'check', when: stocked }, ...edit,
    ];
  }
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
