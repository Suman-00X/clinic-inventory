'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import Icon, { type IconName } from '@/components/Icon';
import { LoaderRing } from '@/components/Loader';
import { Alert, Field, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { useTrail } from '@/lib/back';
import { SessionProvider, useSession } from '@/lib/session';

function Side() {
  const { user, can, unread, hospital } = useSession();
  const path = usePathname();
  const [pw, setPw] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const links: [string, string, IconName, string[]][] = [
    ['/', 'Dashboard', 'home', []],
    ['/stock', 'Inventory', 'box', ['/products', '/suppliers', '/add', '/take-out']],
    ['/entries', 'Transactions', 'list', []],
    ['/bills', 'Bills', 'bill', []],
    ...(can.alerts ? [['/alerts', 'Alerts', 'bell', []] as [string, string, IconName, string[]]] : []),
  ];
  const under = (h: string) => path === h || (h !== '/' && path.startsWith(`${h}/`));
  const account = (
    <>
      <button className="link" onClick={() => { menu.current?.hidePopover(); setPw(true); }}>Password</button>
      <button className="link" onClick={() => api('/auth/logout', { method: 'POST' }).finally(() => location.assign('/login'))}>Sign out</button>
    </>
  );
  return (
    <aside className="side">
      <div className="brand">
        <div>
          <Link href="/">Welcome <b>{user.name}</b> <span className="muted">({user.role})</span></Link>
          {hospital ? <span className="org">for <b>{hospital}</b></span> : can.admin && <Link className="org small" href="/settings?tab=organisation">+ Add organisation name</Link>}
        </div>
        <LoaderRing />
      </div>
      <nav aria-label="Main">{links.map(([h, l, icon, also]) => (
        <Link key={h} href={h} aria-current={under(h) || also.some(under) ? 'page' : undefined}>
          <span className="nav-icon"><Icon name={icon} />{h === '/alerts' && unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}<span className="sr"> new</span></span>}</span>{l}
        </Link>
      ))}</nav>
      {can.admin && <Link className="settings-link" href="/settings" aria-current={under('/settings') ? 'page' : undefined}><span className="nav-icon"><Icon name="gear" /></span>Settings</Link>}
      <div className="me wide">
        {account}
      </div>
      <button className="account-btn" popoverTarget="account" aria-label="Your account"><Icon name="user" /></button>
      <div id="account" ref={menu} popover="auto" className="pop account">
        <div className="who-line"><b>{user.name}</b> <span className="muted">({user.role})</span></div>
        {can.admin && <Link href="/settings" onClick={() => menu.current?.hidePopover()}>Settings</Link>}{account}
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
          <Field label="Current password" required><input name="current" type="password" autoComplete="current-password" required /></Field>
          <Field label="New password" required hint="at least 8 characters"><input name="password" type="password" autoComplete="new-password" minLength={8} required /></Field>
          <Alert>{error}</Alert>
          <div className="actions"><button className="btn primary">Change password</button></div>
        </form>
      )}
    </Modal>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  useTrail();
  return <SessionProvider><div className="shell"><Side /><main>{children}</main></div></SessionProvider>;
}
