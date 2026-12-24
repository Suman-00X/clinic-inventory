'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import ClearFilters from '@/components/ClearFilters';
import Filters from '@/components/Filters';
import DateFilter, { NO_DATES } from '@/components/DateFilter';
import Icon from '@/components/Icon';
import Info from '@/components/Info';
import QuickAdd from '@/components/QuickAdd';
import RecordForm, { type FieldDef } from '@/components/RecordForm';
import Loading, { LoadBox } from '@/components/Loader';
import Select, { toOptions, within } from '@/components/Select';
import { Alert, Field } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { ACTIONS, PERMISSIONS, dateTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Pager, SortBar, Th } from '@/components/Table';
import { paged, sorted, useTable, type Cols } from '@/lib/table';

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

const PEOPLE: Cols = { name: ['User'] };
function Users() {
  const t = useTable('users', PEOPLE, 'name');
  const { user } = useSession();
  const { data, error, reload } = useApi<any[]>('/users');
  const [edit, setEdit] = useState<any>(null);
  const [saving, setSaving] = useState('');
  const [failed, setFailed] = useState('');
  const [added, setAdded] = useState<{ id: number; is_admin: boolean } | null>(null);
  const name: FieldDef = { name: 'name', label: 'Full name', required: true, max: 80 };
  const fields: FieldDef[] = edit?.id
    ? [name, { name: 'password', label: 'New password', hint: 'leave blank to keep the current one', type: 'password' }, { name: 'active', label: 'Active (can sign in)', type: 'check' }]
    : [name, { name: 'username', label: 'Username', required: true, max: 30 }, { name: 'password', label: 'Password', hint: 'at least 8 characters', type: 'password', required: true }, { name: 'is_admin', label: 'This user is an admin', hint: 'Full access, including paying bills, users and the audit log. Their permissions can\'t be changed later.', type: 'check' }];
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
      <div className="head"><div className="title"><h2>Users</h2><Info about="Roles">The ticks decide the role. Purchaser: Add expense. Staff: Take out. Storekeeper: both. Manager: Edit lists, Alerts or Download CSV. Admin*: all five. Admin: also pays bills, manages users and corrects anyone’s transactions.</Info></div><button className="btn primary" onClick={() => setEdit({})}><Icon name="plus" size={18} />Add user</button></div>
      {added && <p className="done" role="status">{added.is_admin ? 'Admin added, with full access.' : 'User added. Now tick what they may do in the highlighted row.'}</p>}
      <Alert>{error || failed}</Alert>
      <table className="stack perms"><thead>
        <tr><Th t={t} k="name" />{PERMISSIONS.map(([k, l, hint]) => <th key={k}><span className="th-info">{l}<Info about={l}>{hint}</Info></span></th>)}<th /></tr>
      </thead><tbody>{paged(sorted(data ?? [], t, { name: (u) => u.name }), t).map((u) => (
        <tr key={u.id} className={added?.id === u.id ? 'is-target' : ''}>
          <td className="who"><b>{u.name}</b> <span className={`tag ${!u.active ? 'b' : u.role === 'Admin' ? 'g' : ['Manager', 'Admin*'].includes(u.role) ? 'o' : ''}`}>{u.active ? u.role : 'Disabled'}</span><div className="muted small">{u.username}{u.id === user.id && ' (you)'}</div></td>
          {PERMISSIONS.map(([k, l]) => <td key={k} className="tick"><label><input type="checkbox" aria-label={`${u.name}: ${l}`} checked={u.permissions.includes(k)} disabled={Boolean(saving) || u.is_admin} onChange={(e) => save(u, k, e.target.checked)} /><span className="show-s">{l}</span></label></td>)}
          <td className="r"><button className="link" onClick={() => setEdit(u)}>Edit</button></td>
        </tr>
      ))}</tbody></table>
      <Pager page={t.page} total={data?.length ?? 0} onPage={t.go} />
      {edit && <RecordForm title={edit.id ? `Edit ${edit.username}` : 'Add user'} path={`/users${edit.id ? `/${edit.id}` : ''}`} method={edit.id ? 'PATCH' : 'POST'} fields={fields} record={edit} onClose={() => setEdit(null)} onSaved={(r) => { if (!edit.id) setAdded(r); setEdit(null); void reload(); }} />}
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
      <ul className="plain">{data?.reasons.map((r: any) => <li key={r.id}><span>{r.name} {!r.active && <span className="tag">Inactive</span>} {!r.allow_expired && <span className="muted small">never takes expired stock</span>}</span><button className="link" onClick={() => setEdit(r)}>Edit</button></li>)}</ul>
      {edit && <QuickAdd kind="reason" meta={data} record={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void reload(); }} />}
    </section>
  );
}

const LOG: Cols = { when: ['When', true], who: ['Who'], action: ['Action'] };
function Audit() {
  const NONE = { user: '', action: '', q: '' };
  const [f, setF] = useState(NONE);
  const [typed, setTyped] = useState('');
  const [dates, setDates] = useState(NO_DATES);
  const [cleared, setCleared] = useState(0);
  const { data: users } = useApi<any[]>('/users');
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const run = useRef(0);
  const query = new URLSearchParams([...Object.entries(f), ...Object.entries(dates)].filter(([, v]) => v)).toString();
  useEffect(() => {
    const t = setTimeout(() => setF((o) => (o.q === typed.trim() ? o : { ...o, q: typed.trim() })), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const t = useTable('audit', LOG, 'when', query);
  async function load() {
    const id = ++run.current;
    setLoading(true);
    try {
      const next = await api(`/audit?${query}&${t.query}`);
      if (id !== run.current) return;
      setD(next);
      setError('');
    } catch (e) {
      if (id === run.current) setError((e as Error).message);
    } finally {
      if (id === run.current) setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [query, t.query]);
  return (
    <section className="card table-wrap"><h2>Audit log</h2>
      <Filters>
        <input type="search" placeholder="Search details, such as #12 or a name" aria-label="Search details" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <Select label="Who" empty="Everyone" value={f.user} onChange={(user) => setF({ ...f, user })} options={within(toOptions(users ?? []), d?.facets.user, f.user)} />
        <Select label="Action" empty="All actions" value={f.action} onChange={(action) => setF({ ...f, action })} options={within(Object.entries(ACTIONS).map(([value, label]) => ({ value, label })), d?.facets.action, f.action)} />
        <DateFilter key={cleared} value={dates} onChange={setDates} />
        <ClearFilters count={[...Object.values(f), dates.from || dates.to].filter(Boolean).length} onClear={() => { setF(NONE); setTyped(''); setDates(NO_DATES); setCleared(cleared + 1); }} />
      </Filters>
      <Alert>{error}</Alert>
      {!d ? !error && <Loading rows /> : !d.items.length ? <p className="muted">Nothing matches these filters.</p> : (
        <LoadBox busy={loading}><SortBar t={t} /><table className="stack"><thead><tr><Th t={t} k="when" /><Th t={t} k="who" /><Th t={t} k="action" /><th>Detail</th></tr></thead><tbody>{d.items.map((a: any) => (
          <tr key={a.id}><td className="nowrap">{dateTime(a.created_at)}</td><td>{a.user_name}</td><td>{ACTIONS[a.action] ?? a.action}</td><td className="small muted">{Object.entries(a.detail).filter(([k, v]) => k !== 'id' && v !== null && v !== '').map(([k, v]) => `${k.replaceAll('_', ' ')}: ${Array.isArray(v) ? v.join(', ') || 'none' : v}`).join(' · ')}</td></tr>
        ))}</tbody></table></LoadBox>
      )}
      {d && <Pager page={t.page} total={d.total} onPage={t.go} />}
    </section>
  );
}
