'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export type Session = { user: { id: number; name: string; username: string; permissions: string[] }; can: Record<string, boolean> };
const Ctx = createContext<Session | null>(null);
export const useSession = () => useContext(Ctx)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Session>('/auth/me').then(setSession, (e) => e.status !== 401 && setError(e.message));
  }, []);
  if (error) return <p className="alert center-note">{error}</p>;
  if (!session) return <p className="muted center-note">Loading…</p>;
  return <Ctx.Provider value={session}>{children}</Ctx.Provider>;
}
