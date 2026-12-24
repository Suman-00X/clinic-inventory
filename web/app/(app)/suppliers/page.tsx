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
import Loading, { LoadBox } from '@/components/Loader';
import Select, { facets, within } from '@/components/Select';
import { Alert } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useKept } from '@/lib/back';
import { day, cash } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { paged, sorted, useTable, type Cols } from '@/lib/table';

const COLS: Cols = { name: ['Supplier'], phone: ['Phone'], gstin: ['GSTIN'], last: ['Last purchase', true], bills: ['Bills', true], bought: ['Bought', true] };

export default function SuppliersPage() {
  const { can } = useSession();
  const [dates, setDates] = useKept('suppliers.dates', NO_DATES);
  const range = dateQuery(dates);
  const { data, error, reload, loading } = useApi<any[]>(`/suppliers${range}`);
  const [q, setQ] = useKept('suppliers.q', '');
  const [status, setStatus] = useKept('suppliers.status', '');
  const [cleared, setCleared] = useState(0);
  const [edit, setEdit] = useState<any>(null);
  const [del, setDel] = useState<any>(null);
  const t = useTable('suppliers', COLS, 'name', [q, status, range].join('|'));
  if (!can.view) return <Alert>You don't have permission to see this list.</Alert>;
  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;
  const { rows, allowed } = facets(data.filter((s) => `${s.name} ${s.phone ?? ''} ${s.gstin ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), { status: (s: any) => [s.active ? 'on' : 'off'] }, { status });
  const gst = rows.some((s) => s.gstin);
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
      <LoadBox busy={loading}><div className="card table-wrap">
        {!rows.length ? <p className="muted">{data.length ? 'No suppliers match.' : 'No suppliers yet.'}</p> : (
          <><SortBar t={t} /><table>
            <thead><tr><Th t={t} k="name" /><Th t={t} k="phone" className="hide-s" />{gst && <Th t={t} k="gstin" className="hide-m" />}<Th t={t} k="last" className="hide-s" /><Th t={t} k="bills" className="r hide-s" /><Th t={t} k="bought" className="r" /><th /></tr></thead>
            <tbody>{paged(sorted(rows, t, { name: (s) => s.name, phone: (s) => s.phone, gstin: (s) => s.gstin, last: (s) => s.last_on, bills: (s) => s.bills, bought: (s) => s.purchased }), t).map((s) => (
              <tr key={s.id}>
                <td><Link className="name" href={`/entries?supplier=${s.id}${range.replace('?', '&')}`}>{s.name}</Link> {!s.active && <span className="tag">Inactive</span>}{s.phone && <div className="muted small show-s">{s.phone}</div>}</td>
                <td className="hide-s nowrap">{s.phone || <span className="muted">–</span>}</td>{gst && <td className="hide-m">{s.gstin || <span className="muted">–</span>}</td>}
                <td className="hide-s nowrap">{s.last_on ? day(s.last_on) : <span className="muted">–</span>}</td>
                <td className="r hide-s"><Link href={`/bills?status=all&supplier=${s.id}`}>{s.bills}</Link></td>
                <td className="r"><b>{cash(s.purchased)}</b></td>
                <td className="r acts">{can.lists && <><button className="link" onClick={() => setEdit(s)}>Edit</button><button className="link bad" onClick={() => setDel(s)}>Delete</button></>}</td>
              </tr>
            ))}</tbody>
          </table></>
        )}
        <Pager page={t.page} total={rows.length} onPage={t.go} />
      </div></LoadBox>
      {del && <DeleteModal what="supplier" name={del.name} path={`/suppliers/${del.id}`} onClose={() => setDel(null)} onDone={() => { setDel(null); void reload(); }} />}
      {edit && <QuickAdd kind="supplier" meta={null} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </>
  );
}
