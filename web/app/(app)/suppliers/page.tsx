'use client';
import Link from 'next/link';
import { useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';

const FIELDS: FieldDef[] = [
  { name: 'name', label: 'Name', required: true, max: 120 },
  { name: 'phone', label: 'Phone', hint: 'optional', max: 20 },
  { name: 'gstin', label: 'GSTIN', hint: 'optional', max: 15 },
  { name: 'address', label: 'Address', hint: 'optional', type: 'area', max: 300 },
  { name: 'active', label: 'Active (shown in purchase dropdowns)', type: 'check', default: true },
];

export default function SuppliersPage() {
  const { can } = useSession();
  const [dates, setDates] = useState(NO_DATES);
  const range = dateQuery(dates);
  const { data, error, reload } = useApi<any[]>(`/suppliers${range}`);
  const [edit, setEdit] = useState<any>(null);
  if (!data) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <div className="head"><h1>Suppliers</h1><div className="row">
        {can.export && <a className="btn" href={`/api/export/dues${range}`}>Export (CSV)</a>}
        {can.suppliers && <button className="btn primary" onClick={() => setEdit({})}>Add supplier</button>}
      </div></div>
      <div className="row filters"><DateFilter value={dates} onChange={setDates} /></div>
      <Alert>{error}</Alert>
      {range && <p className="muted small">Purchased and Paid cover the chosen dates. Due is the full balance today.</p>}
      <div className="card table-wrap">
        {!data.length ? <p className="muted">No suppliers yet.</p> : (
          <table>
            <thead><tr><th>Supplier</th><th className="r hide-s">Purchased</th><th className="r hide-s">Paid</th><th className="r">{range ? 'Due today' : 'Due'}</th><th /></tr></thead>
            <tbody>{data.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/entries?supplier=${s.id}${range.replace('?', '&')}`}>{s.name}</Link> {!s.active && <span className="tag">Inactive</span>}<div className="muted small">{[s.phone, s.gstin].filter(Boolean).join(' · ')}</div>{range && <div className="small show-s">Purchased {money(s.purchased)} · Paid {money(s.paid)}</div>}</td>
                <td className="r hide-s">{money(s.purchased)}</td><td className="r hide-s">{money(s.paid)}</td>
                <td className="r">{s.due < 0 ? <>{money(-s.due)}<div className="good small">Advance</div></> : <b>{money(s.due)}</b>}</td>
                <td className="r acts">{can.payment && s.due > 0 && <Link href={`/new?type=payment&supplier=${s.id}`}>Pay</Link>}{can.payment && s.due > 0 && can.suppliers && <span className="dot"> · </span>}{can.suppliers && <button className="link" onClick={() => setEdit(s)}>Edit</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {edit && <RecordForm title={edit.id ? 'Edit supplier' : 'Add supplier'} path={`/suppliers${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PUT' : 'POST'} fields={FIELDS} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}
