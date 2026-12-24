'use client';
import { QueryClient, keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Options = { method?: string; body?: unknown; form?: FormData };
export async function api<T = any>(path: string, opts: Options = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body || opts.form ? 'POST' : 'GET'),
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.");
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== '/auth/login' && location.pathname !== '/login') location.assign('/login');
  // A refused save can mean that someone else changed it first.
  if (opts.method || opts.body || opts.form) if ((res.ok || [404, 409].includes(res.status)) && !NO_CHANGE.test(path)) void saved();
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'The server is not responding. Please try again.');
  return data;
}

/* ---------- The cache: what was loaded stays until something is saved, here or by someone else ---------- */
const NO_CHANGE = /^\/(auth\/(login|logout|password)|proofs|alerts\/seen)/;
const cache = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, gcTime: 30 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false, networkMode: 'always' } } });
let version: string | undefined;
let unread = 0;
let saving: Promise<void> | null = null;
const listeners = new Set<() => void>();
export const useUnread = () => useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => unread, () => 0);

/** Asks whether anything was saved since the last time. */
async function changed() {
  const r = await api<{ version: string; unread: number }>('/changes');
  const differs = version !== undefined && r.version !== version;
  version = r.version;
  unread = r.unread;
  listeners.forEach((l) => l());
  return differs;
}
/** Loads the open page again if someone else saved something; other pages load again when they are next opened. */
export async function checkChanges() {
  if (!saving && await changed().catch(() => false)) void cache.invalidateQueries();
}
/** After a save here: everything loaded so far is out of date. The version is read first, so nothing saved in between is missed. */
function saved() {
  void cache.cancelQueries();
  void cache.invalidateQueries({ refetchType: 'none' });
  const mine = changed().catch(() => {}).then(() => cache.refetchQueries({ type: 'active', stale: true })).then(() => { if (saving === mine) saving = null; });
  return (saving = mine);
}
/** Alerts were marked as seen: the list is loaded again on the next visit. */
export function alertsSeen() {
  void cache.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/alerts'), refetchType: 'none' });
  void checkChanges();
}

/** Loads a path once and shares it between pages, keeping the last data on screen while a different path loads. */
export function useApi<T = any>(path: string | null) {
  const q = useQuery<T>({ queryKey: [path], queryFn: () => api<T>(path!), enabled: Boolean(path), placeholderData: keepPreviousData as any }, cache);
  return {
    data: q.data ?? null,
    error: q.error?.message ?? '',
    /** The data shown belongs to the previous path. */
    previous: q.isPlaceholderData,
    stale: q.isStale,
    loading: q.isLoading || (q.isPlaceholderData && q.isFetching) || (Boolean(saving) && q.isStale && !q.isError && Boolean(path)),
    reload: async () => { await (saving ?? q.refetch()); },
  };
}

/** Shrinks photos before upload; PDFs and anything unreadable go as they are. */
export async function uploadProof(file: File): Promise<{ id: string; mime: string }> {
  let blob: Blob = file;
  if (file.type.startsWith('image/')) {
    try {
      const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      if (small && small.size < file.size) blob = small;
    } catch {
      /* the server checks the file */
    }
  }
  const form = new FormData();
  form.append('file', blob, 'proof');
  return api('/proofs', { form });
}
