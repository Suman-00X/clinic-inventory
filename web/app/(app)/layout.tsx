'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Field, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { accessLabel } from '@/lib/format';
import { SessionProvider, useSession } from '@/lib/session';

function Side() {
  const { user, can } = useSession();
  const path = usePathname();
  const [pw, setPw] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  // On phones the first group is the bottom bar and the second opens from "More".
  const main = [
    ['/', 'Dashboard', ''],
    ...(can.purchase ? [['/add', 'Add', ' product']] : []), ...(can.use ? [['/use', 'Use', ' product']] : []),
    ['/stock', 'Inventory', ''],
  ];
  const extra = [
    ['/entries', 'Entries'], ['/bills', 'Bills'], ...(can.lists ? [['/products', 'Products'], ['/suppliers', 'Suppliers']] : []),
    ...(can.alerts ? [['/alerts', 'Price alerts']] : []), ...(can.admin ? [['/settings', 'Settings']] : []),
  ];
  const active = (h: string) => (h === '/' ? path === '/' : path === h || path.startsWith(`${h}/`));
  return (
    <aside className="side">
      <div className="brand">Clinic Inventory</div>
      <nav>
        {main.map(([h, l, rest]) => <Link key={h} href={h} aria-current={active(h) ? 'page' : undefined}>{l}{rest && <span className="wide">{rest}</span>}</Link>)}
        <button className="more" aria-expanded={more} aria-current={extra.some(([h]) => active(h)) ? 'page' : undefined} onClick={() => setMore(!more)}>More</button>
      </nav>
      <div className={`extra ${more ? 'open' : ''}`}>{extra.map(([h, l]) => <Link key={h} href={h} aria-current={active(h) ? 'page' : undefined} onClick={() => setMore(false)}>{l}</Link>)}</div>
      <div className="me">
        <div className="hide-s"><b>{user.name}</b><div className="muted">{accessLabel(user.permissions)}</div></div>
        <button className="link" onClick={() => setPw(true)}>Password</button>
        <button className="link" onClick={() => api('/auth/logout', { method: 'POST' }).finally(() => location.assign('/login'))}>Sign out</button>
      </div>
      {pw && <PasswordModal onClose={() => setPw(false)} />}
    </aside>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      await api('/auth/password', { body: Object.fromEntries(new FormData(e.currentTarget)) });
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <Modal title="Change password" onClose={onClose}>
      {done ? <p className="done">Password changed. Other devices were signed out.</p> : (
        <form onSubmit={submit}>
          <Field label="Current password"><input name="current" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" hint="at least 8 characters"><input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
          <Alert>{error}</Alert>
          <div className="actions"><button className="btn primary">Change password</button></div>
        </form>
      )}
    </Modal>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return <SessionProvider><div className="shell"><Side /><main>{children}</main></div></SessionProvider>;
}
