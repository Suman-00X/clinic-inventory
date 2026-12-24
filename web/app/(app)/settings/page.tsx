'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import ClearFilters from '@/components/ClearFilters';
import DateFilter, { NO_DATES } from '@/components/DateFilter';
import Icon from '@/components/Icon';
import Info from '@/components/Info';
import QuickAdd from '@/components/QuickAdd';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import Loading from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert, Field, Modal } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { ACTIONS, PERMISSIONS, dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = ['Users and permissions', 'Take-out reasons', 'Organisation', 'Audit log'] as const;

export default function SettingsPage() {
  return <Suspense><Settings /></Suspense>;
}

function Settings() {
  const { can } = useSession();
  const [tab, setTab] = useState<(typeof TABS)[number]>('Users and permissions');
  const asked = useSearchParams().get('tab');
  useEffect(() => { if (asked === 'organisation') setTab('Organisation'); }, [asked]);
  if (!can.admin) return <Alert>Only the admin can open settings.</Alert>;
  return (
    <>
      <div className="head"><h1>Settings</h1><div className="seg" role="group" aria-label="Section">{TABS.map((t) => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}</div></div>
      {tab === 'Users and permissions' ? <Users /> : tab === 'Take-out reasons' ? <Reasons /> : tab === 'Organisation' ? <Organisation /> : <Audit />}
    </>
  );
}

function Users() {
  const { user } = useSession();
  const { data, error, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState('');
  const [failed, setFailed] = useState('');
  const [makeAdmin, setMakeAdmin] = useState<{ u: any; k: string } | null>(null);
  const [added, setAdded] = useState<number | null>(null);
  const name: FieldDef = { name: 'name', label: 'Full name', required: true, max: 80 };
  const fields: FieldDef[] = edit?.id
    ? [name, { name: 'password', label: 'New password', hint: 'leave blank to keep the current one', type: 'password' }, { name: 'active', label: 'Active (can sign in)', type: 'check' }]
    : [name, { name: 'username', label: 'Username', required: true, max: 30 }, { name: 'password', label: 'Password', hint: 'at least 8 characters', type: 'password', required: true }];
  function toggle(u: any, k: string, on: boolean) {
    // The last tick gives full control, so it is confirmed first.
    if (on && u.permissions.length === PERMISSIONS.length - 1) setMakeAdmin({ u, k });
    else void save(u, k, on);
  }
  async function save(u: any, k: string, on: boolean) {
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
      <p className="muted">Tick what each person may do. It saves at once, and their role follows from the ticks.</p>
      {added && <p className="done" role="status">User added. Now tick what they may do in the highlighted row.</p>}
      <Alert>{error || failed}</Alert>
      <table className="stack perms"><thead>
        <tr><th>User</th>{PERMISSIONS.map(([k, l, hint]) => <th key={k}><span className="th-info">{l}<Info about={l}>{hint}</Info></span></th>)}<th /></tr>
      </thead><tbody>{data?.map((u) => (
        <tr key={u.id} className={added === u.id ? 'is-target' : ''}>
          <td className="who"><b>{u.name}</b> <span className={`tag ${!u.active ? 'b' : u.role === 'Admin' ? 'g' : u.role === 'Manager' ? 'o' : ''}`}>{u.active ? u.role : 'Disabled'}</span><div className="muted small">{u.username}{u.id === user.id && ' (you)'}</div></td>
          {PERMISSIONS.map(([k, l]) => <td key={k} className="tick"><label><input type="checkbox" aria-label={`${u.name}: ${l}`} checked={u.permissions.includes(k)} disabled={Boolean(saving) || u.id === user.id} onChange={(e) => toggle(u, k, e.target.checked)} /><span className="show-s">{l}</span></label></td>)}
          <td className="r"><button className="link" onClick={() => setEdit(u)}>Edit</button></td>
        </tr>
      ))}</tbody></table>
      <div className="roles"><h3>How roles are named</h3><dl>
        {[['Read only', 'no ticks'], ['Purchaser', 'Add expense'], ['Staff', 'Take out'], ['Storekeeper', 'Add expense and Take out'], ['Manager', 'any of Edit lists, Alerts or Download CSV'], ['Admin', 'all five. Only an admin can mark bills as paid, manage users and see the audit log']].map(([r, t]) => <div key={r}><dt>{r}</dt><dd>{t}</dd></div>)}
      </dl></div>
      {makeAdmin && (
        <Modal title={`Make ${makeAdmin.u.name} an admin?`} onClose={() => setMakeAdmin(null)}>
          <p>With all five ticks, {makeAdmin.u.name} becomes an <b>Admin</b>: they can also mark bills as paid, add and change users, and see the audit log.</p>
          <div className="actions"><button className="btn" onClick={() => setMakeAdmin(null)}>Cancel</button><button className="btn primary" onClick={() => { void save(makeAdmin.u, makeAdmin.k, true); setMakeAdmin(null); }}>Make admin</button></div>
        </Modal>
      )}
      {edit && <RecordForm title={edit.id ? `Edit ${edit.username}` : 'Add user'} path={`/users${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PATCH' : 'POST'} fields={fields} record={edit} onClose={() => setEdit(null)} onSaved={(r) => { if (!edit.id) setAdded(r.id); setEdit(null); void reload(); }} />}
    </section>
  );
}

function Organisation() {
  const { hospital, setHospital } = useSession();
  const [name, setName] = useState(hospital);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/auth/hospital', { method: 'PUT', body: { name } });
      setHospital(name.trim());
      setMessage('Saved.');
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <section className="card"><h2>Organisation</h2>
      <form onSubmit={submit} style={{ maxWidth: 420 }}>
        <Field label="Organisation name" hint="shown to everyone at the top of the menu"><input maxLength={80} placeholder="e.g. ABC Hospitals" value={name} onChange={(e) => { setName(e.target.value); setMessage(''); }} /></Field>
        <Alert>{error}</Alert>{message && <p className="done" role="status">{message}</p>}
        <button className="btn primary">Save</button>
      </form>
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
  const NONE = { user: '', action: '', q: '' };
  const [f, setF] = useState(NONE);
  const [typed, setTyped] = useState('');
  const [dates, setDates] = useState(NO_DATES);
  const [cleared, setCleared] = useState(0);
  const { data: users } = useApi<any[]>('/users');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const run = useRef(0);
  const query = new URLSearchParams([...Object.entries(f), ...Object.entries(dates)].filter(([, v]) => v)).toString();
  useEffect(() => {
    const t = setTimeout(() => setF((o) => (o.q === typed.trim() ? o : { ...o, q: typed.trim() })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  async function load(before?: number) {
    const id = ++run.current;
    try {
      const next = await api(`/audit?${query}${before ? `&before=${before}` : ''}`);
      if (id !== run.current) return;
      setD((o: any) => (before ? { ...next, items: [...o.items, ...next.items] } : next));
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    }
  }
  useEffect(() => { void load(); }, [query]);
  return (
    <section className="card table-wrap"><h2>Audit log</h2>
      <div className="row filters">
        <input type="search" placeholder="Search details, such as #12 or a name" aria-label="Search details" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Select label="Who" empty="Everyone" value={f.user} onChange={(user) => setF({ ...f, user })} options={within(toOptions(users ?? []), d?.facets.user, f.user)} />
        <Select label="Action" empty="All actions" value={f.action} onChange={(action) => setF({ ...f, action })} options={within(Object.entries(ACTIONS).map(([value, label]) => ({ value, label })), d?.facets.action, f.action)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[...Object.values(f), dates.from || dates.to].filter(Boolean).length} onClear={() => { setF(NONE); setTyped(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </div>
      <Alert>{error}</Alert>
      {!d ? !error && <Loading rows /> : !d.items.length ? <p className="muted">Nothing matches these filters.</p> : (
        <table className="stack"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Detail</th></tr></thead><tbody>{d.items.map((a: any) => (
          <tr key={a.id}><td className="nowrap">{dateTime(a.created_at)}</td><td>{a.user_name}</td><td>{ACTIONS[a.action] ?? a.action}</td><td className="small muted">{Object.entries(a.detail).filter(([k, v]) => k !== 'id' && v !== null && v !== '').map(([k, v]) => `${k.replaceAll('_', ' ')}: ${Array.isArray(v) ? v.join(', ') || 'none' : v}`).join(' · ')}</td></tr>
        ))}</tbody></table>
      )}
      {d?.more && <div className="actions"><button className="btn" onClick={() => load(d.items.at(-1).id)}>Load more</button></div>}
    </section>
  );
}
