'use client';
import Link from 'next/link';
import { useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import QuickAdd from '@/components/QuickAdd';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { PERMISSIONS, accessLabel, dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = ['Users', 'Use reasons', 'Audit log'] as const;

export default function SettingsPage() {
  const { can } = useSession();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Users');
  if (!can.admin) return <Alert>Only the admin can open settings.</Alert>;
  return (
    <>
      <div className="head"><h1>Settings</h1><div className="seg" role="group" aria-label="Section">{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></div>
      {tab === 'Users' ? <Users /> : tab === 'Use reasons' ? <Reasons /> : <Audit />}
    </>
  );
}

function Users() {
  const { user } = useSession();
  const { data, error, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState('');
  const [failed, setFailed] = useState('');
  const name: FieldDef = { name: 'name', label: 'Full name', required: true, max: 80 };
  const fields: FieldDef[] = edit?.id
    ? [name, { name: 'password', label: 'New password', hint: 'leave blank to keep the current one', type: 'password' }, { name: 'active', label: 'Active (can sign in)', type: 'check' }]
    : [name, { name: 'username', label: 'Username', required: true, max: 30 }, { name: 'password', label: 'Password', hint: 'at least 8 characters', type: 'password', required: true },
        ...PERMISSIONS.map(([k, l, hint]): FieldDef => ({ name: `can_${k}`, label: `${l}: ${hint}`, type: 'check' }))];
  // The new user's ticks become one list; an edit sends its fields as they are.
  const toBody = (v: Record<string, any>) => (edit?.id ? v : { name: v.name, username: v.username, password: v.password, permissions: PERMISSIONS.map(([k]) => k).filter((k) => v[`can_${k}`]) });
  async function toggle(u: any, k: string, on: boolean) {
    setSaving(`${u.id}${k}`);
    setFailed('');
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body: { permissions: on ? [...u.permissions, k] : u.permissions.filter((p: string) => p !== k) } });
      await reload();
    } catch (e) {
      setFailed((e as Error).message);
    }
    setSaving('');
  }
  return (
    <section className="card table-wrap">
      <div className="head"><h2>Users</h2><button className="btn primary" onClick={() => setEdit({})}>Add user</button></div>
      <p className="muted small">Tick what each person may do. It applies at once. With nothing ticked, they can only read. Tick Add and Use together for a manager.</p>
      <Alert>{error || failed}</Alert>
      <table className="stack perms"><thead><tr><th>Name</th>{PERMISSIONS.map(([k, l, hint]) => <th key={k} title={hint}>{l}</th>)}<th /></tr></thead><tbody>{data?.map((u) => (
        <tr key={u.id}>
          <td>{u.name} <span className={`tag ${u.active ? '' : 'b'}`}>{u.active ? accessLabel(u.permissions) : 'Disabled'}</span><div className="muted small">{u.username}</div></td>
          {PERMISSIONS.map(([k, l, hint]) => {
            const all = u.permissions.includes('admin');
            return <td key={k} className="tick"><label title={hint}><input type="checkbox" aria-label={`${u.name}: ${l}`} checked={all || u.permissions.includes(k)} disabled={Boolean(saving) || (k === 'admin' ? u.id === user.id : all)} onChange={(e) => toggle(u, k, e.target.checked)} /><span className="show-s">{l}</span></label></td>;
          })}
          <td className="r"><button className="link" onClick={() => setEdit(u)}>Edit</button></td>
        </tr>
      ))}</tbody></table>
      <details><summary>What each tick allows</summary><dl>{PERMISSIONS.map(([k, l, hint]) => <div key={k} style={{ display: 'contents' }}><dt>{l}</dt><dd>{hint}</dd></div>)}</dl></details>
      {edit && <RecordForm title={edit.id ? `Edit ${edit.username}` : 'Add user'} path={`/users${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PATCH' : 'POST'} fields={fields} record={edit} toBody={toBody} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </section>
  );
}

function Reasons() {
  const { data, error, reload } = useApi('/meta');
  const [edit, setEdit] = useState<any>(null);
  return (
    <section className="card">
      <div className="head"><h2>Why products are taken out</h2><button className="btn primary" onClick={() => setEdit({})}>Add reason</button></div>
      <Alert>{error}</Alert>
      <ul className="plain">{data?.reasons.map((r: any) => <li key={r.id}><span><Link href={`/entries?type=use&reason=${r.id}`}>{r.name}</Link> {!r.active && <span className="tag">Inactive</span>} {!r.allow_expired && <span className="muted small">never takes expired stock</span>}</span><button className="link" onClick={() => setEdit(r)}>Edit</button></li>)}</ul>
      {edit && <QuickAdd kind="reason" meta={data} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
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
