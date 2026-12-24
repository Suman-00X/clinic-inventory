'use client';
import Link from 'next/link';
import { useState } from 'react';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import DeleteModal from '@/components/DeleteModal';
import Icon from '@/components/Icon';
import InventoryTabs from '@/components/InventoryTabs';
import QuickAdd from '@/components/QuickAdd';
import Loading from '@/components/Loader';
import Select, { facets, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { day, money } from '@/lib/format';
import { useSession } from '@/lib/session';

export default function SuppliersPage() {
  const { can } = useSession();
  const [dates, setDates] = useKept('suppliers.dates', NO_DATES);
  const range = dateQuery(dates);
  const { data, error, reload } = useApi<any[]>(`/suppliers${range}`);
  const [q, setQ] = useKept('suppliers.q', '');
  const [status, setStatus] = useKept('suppliers.status', '');
  const [cleared, setCleared] = useState(0);
  const [edit, setEdit] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;
  const { rows, allowed } = facets(data.filter((s) => `${s.name} ${s.phone ?? ''} ${s.gstin ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), { status: (s: any) => [s.active ? 'on' : 'off'] }, { status });
  return (
    <>
      <InventoryTabs>{can.export && <a className="btn" href={`/api/export/suppliers${range}`}>Export</a>}{can.purchase && <button className="btn" onClick={() => setEdit({})}><Icon name="plus" size={18} />New supplier</button>}</InventoryTabs>
      <Filters>
        <input type="search" placeholder="Search name, phone, GSTIN" aria-label="Search suppliers" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select label="Status" empty="Active and inactive" value={status} onChange={setStatus} options={within([{ value: 'on', label: 'Active' }, { value: 'off', label: 'Inactive' }], allowed.status, status)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[q, status, range].filter(Boolean).length} onClear={() => { setQ(''); setStatus(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </Filters>
      <Alert>{error}</Alert>
      <div className="card table-wrap">
        {!rows.length ? <p className="muted">{data.length ? 'No suppliers match.' : 'No suppliers yet.'}</p> : (
          <table>
            <thead><tr><th>Supplier</th><th className="r">Bought</th><th className="r hide-s">Bills</th><th className="hide-s">Last purchase</th><th /></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/entries?supplier=${s.id}${range.replace('?', '&')}`}>{s.name}</Link> {!s.active && <span className="tag">Inactive</span>}<div className="muted small">{[s.phone, s.gstin].filter(Boolean).join(' · ')}</div></td>
                <td className="r"><Link href={`/entries?supplier=${s.id}${range.replace('?', '&')}`}><b>{money(s.purchased)}</b></Link></td>
                <td className="r hide-s"><Link href={`/bills?status=all&supplier=${s.id}`}>{s.bills}</Link></td><td className="hide-s">{s.last_on ? day(s.last_on) : 'None'}</td>
                <td className="r acts">{can.lists && <button className="link" onClick={() => setEdit(s)}>Edit</button>}{can.lists && <span className="dot"> · </span>}{can.lists && <button className="link bad" onClick={() => setDel(s)}>Delete</button>}</td>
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
