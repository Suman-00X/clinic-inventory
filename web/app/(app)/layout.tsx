'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Alert, Field, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { ROLE_LABEL } from '@/lib/format';
import { SessionProvider, useSession } from '@/lib/session';

const CAN_ENTER = ['purchase', 'issue', 'wastage', 'count', 'opening', 'expense', 'payment'];

function Side() {
  const { user, can } = useSession();
  const path = usePathname();
  const [pw, setPw] = useState(false);
  const links = [
    ['/', 'Dashboard'], ['/entries', 'Entries'],
    ...(CAN_ENTER.some((t) => can[t]) ? [['/new', 'New entry']] : []),
    ['/stock', 'Stock'], ['/suppliers', 'Suppliers'],
    ...(can.admin ? [['/settings', 'Settings']] : []),
  ];
  const active = (h: string) => (h === '/' ? path === '/' : path.startsWith(h));
  return (
    <aside className="side">
      <div className="brand">Clinic Inventory</div>
      <nav>{links.map(([h, l]) => <Link key={h} href={h} aria-current={active(h) ? 'page' : undefined}>{l}</Link>)}</nav>
      <div className="me">
        <div className="hide-s"><b>{user.name}</b><div className="muted">{ROLE_LABEL[user.role]}</div></div>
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
