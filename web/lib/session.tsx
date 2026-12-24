'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import Loading from '@/components/Loader';
import { api, checkChanges, useUnread } from './api';

export type Session = { user: { id: number; name: string; username: string; permissions: string[]; role: string }; can: Record<string, boolean>; hospital: string };
type Context = Session & { unread: number; setHospital: (name: string) => void };
const Ctx = createContext<Context | null>(null);
export const useSession = () => useContext(Ctx)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const unread = useUnread();
  useEffect(() => {
    // The version is known before any page loads its data.
    Promise.all([api<Session>('/auth/me'), checkChanges()]).then(([me]) => setSession(me), (e) => e.status !== 401 && setError(e.message));
    const check = () => { if (document.visibilityState === 'visible') void checkChanges(); };
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (error) return <p className="alert center-note">{error}</p>;
  if (!session) return <div className="shell"><div className="ribbon" /><aside className="side"></aside><main><Loading /></main></div>;
  return <Ctx.Provider value={{ ...session, unread, setHospital: (hospital) => setSession({ ...session, hospital }) }}>{children}</Ctx.Provider>;
}
