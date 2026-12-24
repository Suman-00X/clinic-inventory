'use client';
import Link from 'next/link';
import { useState } from 'react';
import DateFilter, { NO_DATES, dateQuery } from '@/components/DateFilter';
import Icon from '@/components/Icon';
import Info from '@/components/Info';
import QuickAdd from '@/components/QuickAdd';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import { Alert } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { PERMISSIONS, accessLabel, dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = ['Users and permissions', 'Take-out reasons', 'Audit log'] as const;

export default function SettingsPage() {
  const { can } = useSession();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Users and permissions');
  if (!can.admin) return <Alert>Only the admin can open settings.</Alert>;
  return (
    <>
      <div className="head"><h1>Settings</h1><div className="seg" role="group" aria-label="Section">{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></div>
      {tab === 'Users and permissions' ? <Users /> : tab === 'Take-out reasons' ? <Reasons /> : <Audit />}
    </>
  );
}

function Users() {
  const { user } = useSession();
  const groups = PERMISSIONS.reduce<[string, number][]>((g, [, , , name]) => (g.at(-1)?.[0] === name ? [...g.slice(0, -1), [name, g.at(-1)![1] + 1]] : [...g, [name, 1]]), []);
  const { data, error, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState('');
  const [failed, setFailed] = useState('');
  const [added, setAdded] = useState<number | null>(null);
  const name: FieldDef = { name: 'name', label: 'Full name', required: true, max: 80 };
  const fields: FieldDef[] = edit?.id
    ? [name, { name: 'password', label: 'New password', hint: 'leave blank to keep the current one', type: 'password' }, { name: 'active', label: 'Active (can sign in)', type: 'check' }]
    : [name, { name: 'username', label: 'Username', required: true, max: 30 }, { name: 'password', label: 'Password', hint: 'at least 8 characters', type: 'password', required: true }];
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
      <div className="head"><h2>Users and permissions</h2><button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" size={18} />Add user</button></div>
      <p className="muted">One row for each user, one column for each permission. Ticks are saved at once. A user with no ticks can only read.</p>
      {added && <p className="done" role="status">User added. Now tick what they may do in the highlighted row.</p>}
      <Alert>{error || failed}</Alert>
      <table className="stack perms"><thead>
        <tr className="groups"><th />{groups.map(([g, n]) => <th key={g} colSpan={n}>{g}</th>)}<th /></tr>
        <tr><th>User</th>{PERMISSIONS.map(([k, l, hint]) => <th key={k}><span className="th-info">{l}<Info about={l}>{hint}.</Info></span></th>)}<th /></tr>
      </thead><tbody>{data?.map((u) => (
        <tr key={u.id} className={added === u.id ? 'is-target' : ''}>
          <td className="who"><b>{u.name}</b> <span className={`tag ${u.active ? '' : 'b'}`}>{u.active ? accessLabel(u.permissions) : 'Disabled'}</span><div className="muted small">{u.username}</div></td>
          {PERMISSIONS.map(([k, l, , g]) => {
            const all = u.permissions.includes('admin');
            const implied = all || (k === 'view' && (u.permissions.includes('edit') || u.permissions.includes('delete')));
            return <td key={k} className="tick"><label><input type="checkbox" aria-label={`${u.name}: ${l}`} checked={implied || u.permissions.includes(k)} disabled={Boolean(saving) || (k === 'admin' ? u.id === user.id : implied)} onChange={(e) => toggle(u, k, e.target.checked)} /><span className="show-s">{l}{g.startsWith('Products') && ' products, suppliers'}</span></label></td>;
          })}
          <td className="r"><button className="link" onClick={() => setEdit(u)}>Edit</button></td>
        </tr>
      ))}</tbody></table>
      {edit && <RecordForm title={edit.id ? `Edit ${edit.username}` : 'Add user'} path={`/users${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PATCH' : 'POST'} fields={fields} record={edit} onClose={() => setEdit(null)} onSaved={(r) => { if (!edit.id) setAdded(r.id); setEdit(null); void reload(); }} />}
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
