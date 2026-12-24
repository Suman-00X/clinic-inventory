'use client';
import { useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { ROLE_LABEL, dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = ['Users', 'Categories', 'Audit log'] as const;

export default function SettingsPage() {
  const { can } = useSession();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Users');
  if (!can.admin) return <Alert>Only the admin can open settings.</Alert>;
  return (
    <>
      <div className="head"><h1>Settings</h1><div className="seg" role="group" aria-label="Section">{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></div>
      {tab === 'Users' ? <Users /> : tab === 'Categories' ? <Categories /> : <Audit />}
    </>
  );
}

function Users() {
  const { data, error, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const role: FieldDef = { name: 'role', label: 'Role', type: 'select', required: true, options: Object.entries(ROLE_LABEL) };
  const name: FieldDef = { name: 'name', label: 'Full name', required: true, max: 80 };
  const fields: FieldDef[] = edit?.id
    ? [name, role, { name: 'password', label: 'New password', hint: 'leave blank to keep the current one', type: 'password' }, { name: 'active', label: 'Active (can sign in)', type: 'check' }]
    : [name, { name: 'username', label: 'Username', required: true, max: 30 }, role, { name: 'password', label: 'Password', hint: 'at least 8 characters', type: 'password', required: true }];
  return (
    <section className="card table-wrap">
      <div className="head"><h2>Users</h2><button className="btn primary" onClick={() => setEdit({})}>Add user</button></div>
      <Alert>{error}</Alert>
      <table><thead><tr><th>Name</th><th>Role</th><th /></tr></thead><tbody>{data?.map((u) => (
        <tr key={u.id}><td>{u.name} {!u.active && <span className="tag b">Disabled</span>}<div className="muted small">{u.username}</div></td><td>{ROLE_LABEL[u.role]}</td><td className="r"><button className="link" onClick={() => setEdit(u)}>Edit</button></td></tr>
      ))}</tbody></table>
      {edit && <RecordForm title={edit.id ? `Edit ${edit.username}` : 'Add user'} path={`/users${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PATCH' : 'POST'} fields={fields} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </section>
  );
}

function Categories() {
  const { data, error, reload } = useApi('/meta');
  const [edit, setEdit] = useState<any>(null);
  const fields: FieldDef[] = [
    { name: 'name', label: 'Name', required: true, max: 120 },
    ...(edit?.id ? [] : [{ name: 'kind', label: 'Used for', type: 'select', required: true, options: [['material', 'Materials'], ['expense', 'Expenses']] } as FieldDef]),
    { name: 'proof_required', label: 'Proof is required', type: 'check' },
    { name: 'active', label: 'Active (shown in dropdowns)', type: 'check', default: true },
  ];
  return (
    <section className="card table-wrap">
      <div className="head"><h2>Categories</h2><button className="btn primary" onClick={() => setEdit({})}>Add category</button></div>
      <Alert>{error}</Alert>
      <table><thead><tr><th>Name</th><th className="hide-s">Used for</th><th>Proof</th><th /></tr></thead><tbody>{data?.categories.map((c: any) => (
        <tr key={c.id}><td>{c.name} {!c.active && <span className="tag">Inactive</span>}<div className="muted small show-s">{c.kind === 'material' ? 'Materials' : 'Expenses'}</div></td><td className="hide-s">{c.kind === 'material' ? 'Materials' : 'Expenses'}</td><td>{c.proof_required ? 'Required' : 'Optional'}</td><td className="r"><button className="link" onClick={() => setEdit(c)}>Edit</button></td></tr>
      ))}</tbody></table>
      {edit && <RecordForm title={edit.id ? 'Edit category' : 'Add category'} path={`/categories${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PUT' : 'POST'} fields={fields} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </section>
  );
}

function Audit() {
  const [dates, setDates] = useState(NO_DATES);
  const range = dateQuery(dates);
  return (
    <section className="card table-wrap"><h2>Audit log</h2>
      <div className="row filters"><DateFilter value={dates} onChange={setDates} /></div>
      <AuditRows key={range} range={range} />
    </section>
  );
}

function AuditRows({ range }: { range: string }) {
  const { data, error } = useApi<any[]>(`/audit${range}`);
  const [older, setOlder] = useState<any[]>([]);
  const [end, setEnd] = useState(false);
  const [moreError, setMoreError] = useState('');
  const rows = [...(data ?? []), ...older];
  async function more() {
    try {
      const next = await api<any[]>(`/audit${range || '?'}${range && '&'}before=${rows.at(-1).id}`);
      setOlder([...older, ...next]);
      setEnd(next.length < 50);
    } catch (e) {
      setMoreError((e as Error).message);
    }
  }
  return (
    <>
      <Alert>{error || moreError}</Alert>
      {data && !data.length && <p className="muted">Nothing recorded in these dates.</p>}
      <table className="stack"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead><tbody>{rows.map((a) => (
        <tr key={a.id}><td className="nowrap">{dateTime(a.created_at)}</td><td>{a.user_name}</td><td className="nowrap">{a.action}</td><td className="small muted">{Object.entries(a.detail).filter(([k]) => k !== 'id').map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join(' · ')}</td></tr>
      ))}</tbody></table>
      {(data?.length ?? 0) >= 50 && !end && <div className="actions"><button className="btn" onClick={more}>Load more</button></div>}
    </>
  );
}
