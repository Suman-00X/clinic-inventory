'use client';
import Link from 'next/link';
import { useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import DeleteModal from '@/components/DeleteModal';
import Icon from '@/components/Icon';
import InventoryTabs from '@/components/InventoryTabs';
import QuickAdd from '@/components/QuickAdd';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function SuppliersPage() {
  const { can } = useSession();
  const [dates, setDates] = useState(NO_DATES);
  const range = dateQuery(dates);
  const { data, error, reload } = useApi<any[]>(`/suppliers${range}`);
  const [edit, setEdit] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!data) return error ? <Alert>{error}</Alert> : <p className="muted">Loading…</p>;
  return (
    <>
      <InventoryTabs>{can.export && <a className="btn" href={`/api/export/suppliers${range}`}>Export</a>}{can.purchase && <button className="btn" onClick={() => setEdit({})}><Icon name="plus" size={18} />New supplier</button>}</InventoryTabs>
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
                <td className="r hide-s">{money(s.purchased)}</td><td className="r hide-s"><Link href={`/bills?status=paid&supplier=${s.id}`}>{money(s.paid)}</Link></td>
                <td className="r"><Link href={`/bills?supplier=${s.id}${s.due ? '' : '&status=all'}`}><b>{money(s.due)}</b></Link></td>
                <td className="r acts">{can.edit && <button className="link" onClick={() => setEdit(s)}>Edit</button>}{can.edit && can.delete && <span className="dot"> · </span>}{can.delete && <button className="link bad" onClick={() => setDel(s)}>Delete</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {del && <DeleteModal what="supplier" name={del.name} path={`/suppliers/${del.id}`} onClose={() => setDel(null)} onDone={() => { setDel(null); void reload(); }} />}
      {edit && <QuickAdd kind="supplier" meta={null} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}
