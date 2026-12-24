'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { clearTrail } from '@/lib/back';
import { Alert, Field } from '@/components/ui';

export default function Login() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(clearTrail, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { body: Object.fromEntries(new FormData(e.currentTarget)) });
      location.assign('/');
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="login">
      <form className="card" method="post" onSubmit={submit}>
        <h1>Clinic Inventory</h1>
        <Field label="Username"><input name="username" autoComplete="username" autoCapitalize="none" required autoFocus /></Field>
        <Field label="Password"><input name="password" type="password" autoComplete="current-password" required /></Field>
        <Alert>{error}</Alert>
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div>
  );
}
