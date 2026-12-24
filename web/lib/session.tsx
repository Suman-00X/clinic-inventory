'use client';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import Loading, { LoaderRing } from '@/components/Loader';
import { api } from './api';

export type Session = { user: { id: number; name: string; username: string; permissions: string[]; role: string }; can: Record<string, boolean>; hospital: string };
type Context = Session & { unread: number; refreshAlerts: () => void; setHospital: (name: string) => void };
const Ctx = createContext<Context | null>(null);
export const useSession = () => useContext(Ctx)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const [unread, setUnread] = useState(0);
  const path = usePathname();
  const alerts = session?.can.alerts;
  const refreshAlerts = useCallback(() => {
    if (alerts) api('/alerts/count').then((r) => setUnread(r.unread), () => {});
  }, [alerts]);
  // Checked on every page, and each minute while the tab is open.
  useEffect(refreshAlerts, [refreshAlerts, path]);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && refreshAlerts(), 60_000);
    return () => clearInterval(t);
  }, [refreshAlerts]);
  useEffect(() => {
    api<Session>('/auth/me').then(setSession, (e) => e.status !== 401 && setError(e.message));
  }, []);
  if (error) return <p className="alert center-note">{error}</p>;
  if (!session) return <div className="shell"><aside className="side"><div className="brand"><LoaderRing /></div></aside><main><Loading /></main></div>;
  return <Ctx.Provider value={{ ...session, unread, refreshAlerts, setHospital: (hospital) => setSession({ ...session, hospital }) }}>{children}</Ctx.Provider>;
}
